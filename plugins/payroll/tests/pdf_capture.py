"""Stand-in for the Gotenberg renderer: it spends the ticket like Chromium would and keeps the payload."""
from contextlib import contextmanager
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from rest_framework.test import APIClient

STUB_PDF = b'%PDF-1.4\n%%EOF\n'


class PdfRenderCapture:
    def __init__(self, pdf=STUB_PDF):
        self.pdf = pdf
        self.payloads = []
        self.calls = []

    def __call__(self, url, **kwargs):
        token = parse_qs(urlsplit(url).query)['token'][0]
        response = APIClient().get('/api/exports/data/', {'token': token})
        if response.status_code != 200:
            raise AssertionError(f'The print data endpoint answered {response.status_code}.')
        self.payloads.append(response.json())
        self.calls.append(kwargs)
        return self.pdf


@contextmanager
def capture_pdf_renders(pdf=STUB_PDF):
    """Patch the renderer for interactive (view) and batch (service) callers alike."""
    capture = PdfRenderCapture(pdf)
    with (
        patch('apps.reports.export_views.render_url_to_pdf', capture),
        patch('core.utils.pdf_render.render_url_to_pdf', capture),
    ):
        yield capture
