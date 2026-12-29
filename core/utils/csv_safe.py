"""One safe path for CSV files and spreadsheet cells: formulas, control characters, encoding, file name."""
import csv

from django.http import HttpResponse, StreamingHttpResponse
from django.utils.http import content_disposition_header
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

_FORMULA_TRIGGERS = ("=", "+", "-", "@", "\t", "\r")


def csv_safe(value):
    """Return a value safe to write into a CSV cell.

    Free text whose first non-space character is ``= + - @``, tab or CR is
    prefixed with ``'`` so Excel/Sheets treat it as text, not a formula. Only
    ``str`` is touched: numbers (a legitimate ``-5``) pass through, ``None``
    becomes an empty cell.
    """
    if value is None:
        return ""
    if isinstance(value, str) and value.lstrip(" ").startswith(_FORMULA_TRIGGERS):
        return f"'{value}"
    return value


CELL_LIMIT = 32000  # Excel refuses a cell above 32767 characters


def xlsx_safe(value):
    """Like ``csv_safe`` for a spreadsheet cell, but ``None`` stays ``None``.

    openpyxl/xlsxwriter store a string starting with ``=`` as a formula, so the
    same ``'`` prefix applies. Control characters no workbook can hold (a pasted
    Word line break) are dropped, or one row would fail the whole file. Dates and
    numbers pass through untouched.
    """
    if value is None:
        return None
    if isinstance(value, str):
        value = ILLEGAL_CHARACTERS_RE.sub("", value)
    return csv_safe(value)


def xlsx_safe_row(row):
    """Neutralise every cell of a row before ``ws.append(row)``."""
    return [xlsx_safe(v) for v in row]


class _Echo:
    """``csv.writer`` target that hands each line back instead of storing it."""

    def write(self, value):
        return value


def _csv_lines(header, rows):
    writer = csv.writer(_Echo())
    yield "\ufeff"  # Excel reads the file as UTF-8 only with this mark.
    yield writer.writerow(header)
    for row in rows:
        yield writer.writerow([csv_safe(value) for value in row])


def csv_response(filename, header, rows, *, stream=True):
    """A CSV download. ``stream=False`` builds it whole, so an error is an error and not a cut-off file."""
    response_class = StreamingHttpResponse if stream else HttpResponse
    response = response_class(_csv_lines(header, rows), content_type="text/csv")
    response["Content-Disposition"] = content_disposition_header(True, filename)
    return response
