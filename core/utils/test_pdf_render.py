import io
import json
from email import policy
from email.parser import BytesParser
from http.client import IncompleteRead
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from django.test import SimpleTestCase, override_settings
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from core.utils.pdf_render import (
    MAX_RENDER_BYTES,
    RendererBusy,
    RendererTimeout,
    RendererUnavailable,
    RenderFailed,
    render_url_to_pdf,
    render_url_to_png,
    renderer_healthy,
)

URL = 'http://frontend:8080/export/example?token=example'
# Gotenberg stops waiting as soon as the page reports an error, so the render fails fast.
WAIT_EXPRESSION = "window.__REPORT_READY__ === true || typeof window.__REPORT_ERROR__ === 'string'"


def make_pdf(*pages):
    """One A4 page per text, written with pypdf and a raw content stream; no pages gives an empty PDF."""
    writer = PdfWriter()
    for text in pages:
        page = writer.add_blank_page(width=595, height=842)
        font = DictionaryObject({
            NameObject('/Type'): NameObject('/Font'),
            NameObject('/Subtype'): NameObject('/Type1'),
            NameObject('/BaseFont'): NameObject('/Helvetica'),
        })
        page[NameObject('/Resources')] = DictionaryObject({
            NameObject('/Font'): DictionaryObject({NameObject('/F1'): writer._add_object(font)}),
        })
        stream = DecodedStreamObject()
        stream.set_data(f'BT /F1 12 Tf 40 700 Td ({text}) Tj ET'.encode('latin-1'))
        page[NameObject('/Contents')] = writer._add_object(stream)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


@override_settings(PDF_RENDERER_URL='http://renderer:3000/', PDF_RENDER_TIMEOUT_SECONDS=45)
class RendererTests(SimpleTestCase):
    def setUp(self):
        patcher = patch('core.utils.pdf_render.urlopen')
        self.urlopen = patcher.start()
        self.addCleanup(patcher.stop)
        self.response = self.urlopen.return_value.__enter__.return_value
        self.response.status = 200

    def multipart(self):
        request = self.urlopen.call_args.args[0]
        raw = f'Content-Type: {request.get_header("Content-type")}\r\n\r\n'.encode() + request.data
        message = BytesParser(policy=policy.default).parsebytes(raw)
        return {
            part.get_param('name', header='content-disposition'): part
            for part in message.iter_parts()
        }

    def test_pdf_form_options_and_footer(self):
        pdf = make_pdf('Report marker')
        self.response.read.return_value = pdf
        self.assertEqual(render_url_to_pdf(
            URL, title='<report & charts>', expected_marker='Report marker',
        ), pdf)
        request = self.urlopen.call_args.args[0]
        self.assertEqual(request.full_url, 'http://renderer:3000/forms/chromium/convert/url')
        self.assertEqual(request.get_method(), 'POST')
        self.assertEqual(self.urlopen.call_args.kwargs['timeout'], 45)
        parts = self.multipart()
        for name, value in {
            'url': URL, 'waitForExpression': WAIT_EXPRESSION,
            'paperWidth': '8.27', 'paperHeight': '11.69', 'preferCssPageSize': 'true',
            'printBackground': 'true', 'emulatedMediaType': 'print',
            'failOnConsoleExceptions': 'true', 'failOnHttpStatusCodes': '[499,599]',
            'failOnResourceHttpStatusCodes': '[499,599]',
        }.items():
            self.assertEqual(parts[name].get_content(), value)
        self.assertEqual(json.loads(parts['metadata'].get_content()), {
            'Title': '<report & charts>', 'Producer': 'Engineering Tracker', 'Creator': 'Engineering Tracker',
        })
        footer = parts['files'].get_content()
        self.assertEqual(parts['files'].get_filename(), 'footer.html')
        self.assertIn('&lt;report &amp; charts&gt;', footer)
        self.assertIn('class="pageNumber"', footer)
        self.assertIn('class="totalPages"', footer)

    def test_landscape_and_timeout_override(self):
        self.response.read.return_value = make_pdf('Report')
        render_url_to_pdf(URL, title='Report', landscape=True, timeout=20)
        parts = self.multipart()
        self.assertEqual(parts['paperWidth'].get_content(), '11.69')
        self.assertEqual(parts['paperHeight'].get_content(), '8.27')
        self.assertEqual(self.urlopen.call_args.kwargs['timeout'], 20)

    def test_invalid_and_misdirected_pdfs_are_rejected(self):
        for data in (
            b'<html>broken</html>', b'%PDF-1.7', b'%PDF-1.7\n%%EOF', make_pdf(),
            make_pdf('wrong report', 'wanted marker'), make_pdf('wanted marker') + b' ' * 1024,
        ):
            with self.subTest(data=data[:24]), self.assertRaises(RenderFailed):
                self.response.read.return_value = data
                render_url_to_pdf(URL, title='Report', expected_marker='wanted marker')

    def test_expected_marker_accepts_unicode_minus(self):
        # Plus Jakarta Sans / Chromium PDF text extraction maps hyphens between
        # digits (e.g. "2086-03" on PrintCover) to U+2212 MINUS SIGN.
        data = make_pdf('2086-03')
        self.response.read.return_value = data
        with patch('core.utils.pdf_render.PdfReader') as reader_cls:
            page = reader_cls.return_value.pages.__getitem__.return_value
            reader_cls.return_value.pages.__len__.return_value = 1
            page.extract_text.return_value = 'Payroll run\n2086\u221203'
            self.assertEqual(render_url_to_pdf(URL, title='Report', expected_marker='2086-03'), data)

    def test_screenshot_form_and_reject_non_png(self):
        png = b'\x89PNG\r\n\x1a\nimage'
        self.response.read.return_value = png
        self.assertEqual(render_url_to_png(URL, width=1200, height=900, timeout=10), png)
        self.assertEqual(self.urlopen.call_args.args[0].full_url,
                         'http://renderer:3000/forms/chromium/screenshot/url')
        self.assertEqual(self.urlopen.call_args.kwargs['timeout'], 10)
        parts = self.multipart()
        self.assertEqual(parts['format'].get_content(), 'png')
        self.assertEqual(parts['width'].get_content(), '1200')
        self.assertEqual(parts['height'].get_content(), '900')
        self.assertEqual(parts['waitForExpression'].get_content(), WAIT_EXPRESSION)
        self.response.read.return_value = b'error'
        with self.assertRaises(RenderFailed):
            render_url_to_png(URL)
        self.assertNotIn('width', self.multipart())

    def test_oversized_output_is_rejected(self):
        for render, prefix in ((lambda: render_url_to_pdf(URL, title='Report'), b'%PDF-'),
                               (lambda: render_url_to_png(URL), b'\x89PNG\r\n\x1a\n')):
            with self.subTest(prefix=prefix):
                self.response.read.return_value = prefix + b'0' * MAX_RENDER_BYTES
                with self.assertRaisesMessage(RenderFailed, 'Rendered output exceeds maximum size.'):
                    render()
                self.response.read.assert_called_with(MAX_RENDER_BYTES + 1)

    def test_transport_and_http_error_mapping(self):
        for error, expected in (
            (URLError(ConnectionRefusedError()), RendererUnavailable),
            (URLError(TimeoutError()), RendererTimeout),
            (TimeoutError(), RendererTimeout),
            (IncompleteRead(b'truncated'), RenderFailed),
            *((HTTPError(URL, status, 'error', {}, io.BytesIO()), expected) for status, expected in (
                (429, RendererBusy), (503, RendererUnavailable), (504, RendererTimeout),
                (409, RenderFailed), (500, RenderFailed),
            )),
        ):
            with self.subTest(error=error), self.assertRaises(expected):
                self.urlopen.side_effect = error
                render_url_to_pdf(URL, title='Report')

    def test_health_requires_api_and_chromium_to_be_up(self):
        for payload, expected in (
            ({'status': 'up', 'details': {'chromium': {'status': 'up'}}}, True),
            ({'status': 'down', 'details': {'chromium': {'status': 'up'}}}, False),
            ({'status': 'up', 'details': {'chromium': {'status': 'down'}}}, False),
            ({'status': 'up'}, False),
            ([], False),
        ):
            with self.subTest(payload=payload):
                self.response.read.return_value = json.dumps(payload).encode()
                self.assertIs(renderer_healthy(timeout=1), expected)
        self.assertEqual(self.urlopen.call_args.args[0].full_url, 'http://renderer:3000/health')
        self.assertEqual(self.urlopen.call_args.args[0].get_method(), 'GET')
        self.assertEqual(self.urlopen.call_args.kwargs['timeout'], 1)
        self.response.read.return_value = b'error'
        self.assertFalse(renderer_healthy())
        self.urlopen.side_effect = URLError('unreachable')
        self.assertFalse(renderer_healthy())
