"""Gotenberg Chromium client for server-generated exports."""

import html
import io
import json
from http.client import HTTPException, IncompleteRead
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import uuid4

from django.conf import settings
from pypdf import PdfReader


# Exit the wait as soon as the page reports an error; the marker check then raises RenderFailed.
WAIT_FOR_EXPRESSION = "window.__REPORT_READY__ === true || typeof window.__REPORT_ERROR__ === 'string'"
MAX_RENDER_BYTES = 50 * 1024 * 1024


class RendererUnavailable(Exception):
    """The renderer is offline or temporarily unavailable."""


class RendererBusy(Exception):
    """The renderer queue is full."""


class RendererTimeout(Exception):
    """The renderer did not respond in time."""


class RenderFailed(Exception):
    """Chromium failed or the rendered artifact did not validate."""


def _renderer_url(path: str) -> str:
    return f'{settings.PDF_RENDERER_URL.rstrip("/")}{path}'


def _open(request, timeout):
    """Open a renderer request. Only http(s) is allowed; the URL comes from settings."""
    if not request.full_url.startswith(('http://', 'https://')):
        raise OSError('The PDF renderer URL must use http or https.')
    return urlopen(request, timeout=timeout)  # nosec B310 - scheme checked above


def renderer_healthy(timeout=3) -> bool:
    request = Request(_renderer_url('/health'))
    try:
        with _open(request, timeout) as response:
            if response.status != 200:
                return False
            payload = json.load(response)
        return payload['status'] == 'up' and payload['details']['chromium']['status'] == 'up'
    except (OSError, HTTPException, KeyError, TypeError, ValueError):
        return False


def _multipart_request(path, fields, footer):
    boundary = uuid4().hex
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'
        for name, value in fields.items()
    ]
    if footer is not None:
        parts.append(
            f'--{boundary}\r\n'
            'Content-Disposition: form-data; name="files"; filename="footer.html"\r\n'
            'Content-Type: text/html; charset=utf-8\r\n\r\n'
            f'{footer}\r\n'
        )
    parts.append(f'--{boundary}--\r\n')
    return Request(
        _renderer_url(path), data=''.join(parts).encode(),
        headers={'Content-Type': f'multipart/form-data; boundary={boundary}'},
        method='POST',
    )


def _render(path, url, fields, *, timeout, footer=None):
    if timeout is None:
        timeout = settings.PDF_RENDER_TIMEOUT_SECONDS
    request = _multipart_request(path, {
        'url': url,
        'waitForExpression': WAIT_FOR_EXPRESSION,
        'failOnConsoleExceptions': 'true',
        'failOnHttpStatusCodes': '[499,599]',
        'failOnResourceHttpStatusCodes': '[499,599]',
        **fields,
    }, footer)
    try:
        with _open(request, timeout) as response:
            data = response.read(MAX_RENDER_BYTES + 1)
    except HTTPError as exc:
        exc.close()
        error = {429: RendererBusy, 503: RendererUnavailable, 504: RendererTimeout}.get(
            exc.code, RenderFailed,
        )
        raise error(f'Renderer returned HTTP {exc.code}.') from None
    except TimeoutError:
        raise RendererTimeout('The renderer timed out.') from None
    except URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            raise RendererTimeout('The renderer timed out.') from None
        raise RendererUnavailable('Could not reach the renderer.') from None
    except IncompleteRead:
        raise RenderFailed('The renderer returned an incomplete response.') from None
    except (OSError, HTTPException):
        raise RendererUnavailable('Could not reach the renderer.') from None
    if len(data) > MAX_RENDER_BYTES:
        raise RenderFailed('Rendered output exceeds maximum size.')
    return data


def render_url_to_pdf(url, *, title, timeout=None, expected_marker=None, landscape=False) -> bytes:
    width, height = ('11.69', '8.27') if landscape else ('8.27', '11.69')
    footer = (
        '<html><head><meta charset="utf-8"></head><body>'
        '<div style="font: 9px sans-serif; width: 100%; margin: 0 12mm; '
        'display: flex; justify-content: space-between;">'
        f'<span>{html.escape(title)}</span>'
        '<span><span class="pageNumber"></span> / <span class="totalPages"></span></span>'
        '</div></body></html>'
    )
    data = _render('/forms/chromium/convert/url', url, {
        'paperWidth': width,
        'paperHeight': height,
        'marginTop': '0',
        'marginBottom': '0',
        'marginLeft': '0',
        'marginRight': '0',
        'preferCssPageSize': 'true',
        'printBackground': 'true',
        'emulatedMediaType': 'print',
        'metadata': json.dumps({
            'Title': title, 'Producer': 'Engineering Tracker', 'Creator': 'Engineering Tracker',
        }),
    }, timeout=timeout, footer=footer)
    if not data.startswith(b'%PDF-') or b'%%EOF' not in data[-1024:]:
        raise RenderFailed('Invalid PDF header or trailer.')
    try:
        pages = PdfReader(io.BytesIO(data), strict=False).pages
        has_pages = len(pages) > 0
        # Plus Jakarta Sans / Chromium PDF text extraction maps hyphens between
        # digits to U+2212 MINUS SIGN; normalize both sides before checking.
        page_text = (pages[0].extract_text() or '').replace('\u2212', '-') if has_pages else ''
        has_marker = expected_marker is None or (
            has_pages and expected_marker.replace('\u2212', '-') in page_text
        )
    except Exception:
        # pypdf can raise parser, stream decoding or text extraction errors on malformed files.
        raise RenderFailed('The rendered PDF could not be read.') from None
    if not has_pages or not has_marker:
        raise RenderFailed('The rendered PDF is missing a page or its expected content.')
    return data


def render_url_to_png(url, *, width=None, height=None, timeout=None) -> bytes:
    fields = {'format': 'png'}
    if width is not None:
        fields['width'] = str(width)
    if height is not None:
        fields['height'] = str(height)
    data = _render('/forms/chromium/screenshot/url', url, fields, timeout=timeout)
    if not data.startswith(b'\x89PNG\r\n\x1a\n'):
        raise RenderFailed('Invalid PNG signature.')
    return data
