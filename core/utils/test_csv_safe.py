from django.test import SimpleTestCase

from core.utils.csv_safe import csv_safe


class CsvSafeTests(SimpleTestCase):
    def test_prefixes_formula_triggers_in_text(self):
        for text in ("=1+1", "+1", "-1", "@a", "\tx", "\rx", "  =1"):
            self.assertEqual(csv_safe(text), f"'{text}")

    def test_leaves_normal_text_numbers_and_none_alone(self):
        self.assertEqual(csv_safe("plain"), "plain")
        self.assertEqual(csv_safe(-5), -5)
        self.assertEqual(csv_safe(4.5), 4.5)
        self.assertEqual(csv_safe(None), "")
        self.assertEqual(csv_safe(""), "")


class XlsxSafeTests(SimpleTestCase):
    def test_none_stays_none_and_text_is_neutralised(self):
        from core.utils.csv_safe import xlsx_safe, xlsx_safe_row

        self.assertIsNone(xlsx_safe(None))
        self.assertEqual(xlsx_safe("=1+1"), "'=1+1")
        self.assertEqual(xlsx_safe(-5), -5)
        self.assertEqual(xlsx_safe_row(["a", None, "@x", 3]), ["a", None, "'@x", 3])

    def test_control_characters_excel_refuses_are_dropped(self):
        """A pasted Word line break (0x0B) made openpyxl raise and the whole export answer 500."""
        from openpyxl import Workbook

        from core.utils.csv_safe import xlsx_safe

        self.assertEqual(xlsx_safe("first\x0bsecond\nthird"), "firstsecond\nthird")
        # Dropping the character must not uncover a formula.
        self.assertEqual(xlsx_safe("\x0b=1+1"), "'=1+1")
        Workbook().active.append([xlsx_safe("a\x00\x0b\x1fb")])


class CsvResponseTests(SimpleTestCase):
    HEADER = ["Name", "Note"]
    ROWS = [["Zoë", "=1+1"], ["Çela", None]]

    def test_is_a_named_download_excel_reads_as_utf8(self):
        from core.utils.csv_safe import csv_response

        response = csv_response("people.csv", self.HEADER, iter(self.ROWS))
        self.assertEqual(response["Content-Type"], "text/csv")
        self.assertEqual(response["Content-Disposition"], 'attachment; filename="people.csv"')
        body = b"".join(response.streaming_content)
        self.assertTrue(body.startswith(b"\xef\xbb\xbf"))
        self.assertEqual(body.decode("utf-8-sig"), "Name,Note\r\nZoë,'=1+1\r\nÇela,\r\n")

    def test_can_be_built_whole_so_an_error_is_not_a_truncated_file(self):
        from core.utils.csv_safe import csv_response

        response = csv_response("people.csv", self.HEADER, iter(self.ROWS), stream=False)
        self.assertFalse(response.streaming)
        self.assertEqual(response.content.decode("utf-8-sig").splitlines()[1], "Zoë,'=1+1")
