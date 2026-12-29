"""The minutes as a Word file, in the layout of the owner's two templates.

Standard library only. It prints what it is given: pass the ``shared_view`` of the reader,
and the confidential row only for the author who asked for it.
"""
import re
from datetime import date
from io import BytesIO
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

from core.utils.timezone_local import business_tz

from .meeting_minutes import split_tasks
from .meeting_template import texts_of
from .models import TeamMeetingDetail

# XML 1.0 allows no other control characters, not even escaped.
_ILLEGAL = re.compile('[^\t\n\r\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]')
_MINUTES = re.compile(r'\s*\((\d+ min)\)\s*$')
_NAMESPACE = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
_PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
_OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
_WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
# Letter paper with one-inch margins, as the templates: 9360 twips of text.
_PAGE = (
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" '
    'w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>')


def _run(text, properties='') -> str:
    lines = _ILLEGAL.sub('', str(text)).splitlines() or ['']
    words = '<w:br/>'.join(f'<w:t xml:space="preserve">{escape(line)}</w:t>' for line in lines)
    return f'<w:r>{f"<w:rPr>{properties}</w:rPr>" if properties else ""}{words}</w:r>'


def _paragraph(text, style=None, *, bold=False, small=False) -> str:
    properties = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ''
    run = ('<w:b/>' if bold else '') + ('<w:color w:val="64748b"/><w:sz w:val="17"/>' if small else '')
    return f'<w:p>{properties}{_run(text, run)}</w:p>'


def _table(widths, header, rows) -> str:
    """``rows`` hold one value per cell: a text, or the ready paragraphs of the cell."""
    def cell(width, value):
        body = ''.join(value) if isinstance(value, list) else _paragraph(value)
        return f'<w:tc><w:tcPr><w:tcW w:w="{width}" w:type="dxa"/></w:tcPr>{body or "<w:p/>"}</w:tc>'

    def row(values, *, head=False):
        repeat = '<w:trPr><w:tblHeader/></w:trPr>' if head else ''
        return f'<w:tr>{repeat}{"".join(cell(w, v) for w, v in zip(widths, values))}</w:tr>'

    # As the templates: thin grey rules between rows and columns, nothing at the sides, no shading.
    borders = ''.join(
        f'<w:{side} w:val="nil"/>' if color is None else
        f'<w:{side} w:val="single" w:sz="4" w:space="0" w:color="{color}"/>'
        for side, color in (('top', 'cbd5e1'), ('left', None), ('bottom', 'cbd5e1'), ('right', None),
                            ('insideH', 'e2e8f0'), ('insideV', 'e2e8f0')))
    grid = ''.join(f'<w:gridCol w:w="{width}"/>' for width in widths)
    return (
        f'<w:tbl><w:tblPr><w:tblW w:w="{sum(widths)}" w:type="dxa"/><w:tblBorders>{borders}</w:tblBorders>'
        f'<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>'
        f'{row(header, head=True)}{"".join(row(values) for values in rows)}</w:tbl>')


def _bullets(bullets) -> list:
    return [_paragraph(f'• {bullet}') for bullet in bullets]


def _day(value) -> str:
    return f'{date.fromisoformat(str(value)):%d.%m.%Y}' if value else '—'


def _split_minutes(text) -> tuple:
    """``('words', ' (4 min)')``: the time stands at the end of a hint."""
    match = _MINUTES.search(text)
    return (text[:match.start()], f' ({match[1]})') if match else (text, '')


def _names(header) -> str:
    """The names that no table of the template holds."""
    pairs = (('Line Manager', 'line_manager'), ('HBPR', 'hbpr'), ('Project Manager', 'project_manager'))
    return ' · '.join(f'{label}: {header[key]}' for label, key in pairs if header.get(key))


def _action_rows(items, *, escalation) -> list:
    rows = []
    for item in items:
        text = item['text']
        if item.get('reason'):
            text = f"{text} (Reason: {item['reason']})"
        if not escalation and item.get('escalate'):  # the 1-on-1 template has no column for it
            text = f'{text} (Flagged for PM)'
        row = [text, item['owner'] or '—', _day(item['due_date']), item['status'] or '—']
        if escalation:
            # Only the partner version says what is escalated; for others the cell stays empty.
            row.append(('Yes' if item['escalate'] else 'No') if 'escalate' in item else '')
        rows.append(row)
    return rows


def _one_on_one(meeting, minutes, texts) -> list:
    header, facts = minutes['header'], {row['label']: row['value'] for row in minutes['summary']}
    bullets = {section['key']: section['bullets'] for section in minutes['sections']}
    pulse = ' | '.join(
        f'{name}: {facts[label]}' for name, label in (
            ('Allocation', 'Allocation'), ('Workload', 'Workload pulse'), ('Autonomy', 'Autonomy pulse'),
            ('Motivation', 'Motivation pulse'))
        if label in facts)
    topics = []
    for number, section in enumerate(texts, 1):
        hint, time = _split_minutes(section['hint'])
        topics.append([
            [_paragraph(f"{number}. {section['heading']}{time}", bold=True), _paragraph(hint, small=True)],
            _bullets(bullets.get(section['key'], [])),
        ])
    return [
        _paragraph('1-on-1 (15 min)', 'Title'),
        _paragraph(_names(header)),
        _paragraph('Block 1: MoM & Meeting Summary', 'Heading1'),
        _paragraph('Table 1 — Quick Pulse (1 min)', 'Heading2'),
        _table((4680, 4680), ['Field', 'Value'], [
            ['Employee / Client / Manager', ' | '.join((
                header.get('employee') or '—', ', '.join(header.get('clients') or []) or '—',
                header.get('manager') or '—'))],
            ['Date & Month', _day(minutes['date'])],
            ['Allocation & Pulse (1–5)', pulse or '—'],
            ['Standby & Overtime this month', facts.get('Standby and overtime load', '—')],
        ]),
        _paragraph('Table 2 — Discussion Points (capture 1–2 concise bullets live, no MoM rewrite needed)', 'Heading2'),
        _table((4680, 4680), ['Topic (per Governance)', 'Short Notes & Decisions'], topics),
        _paragraph('Table 3 — Action Points & Follow-up (3 min)', 'Heading2'),
        _table(
            (4560, 2000, 1500, 1300),
            ['Action Item (include open follow-ups from last month)', 'Owner', 'Due Date', 'Status'],
            _action_rows(minutes['action_items'], escalation=False)),
    ]


def _attendees(rows) -> str:
    present, absent, unrecorded = [], [], []
    for row in rows:
        name = row['name'] + (f" ({row['role']})" if row['role'] else '')
        status = row['status'] or ''
        if status.startswith('Absent'):
            reason = status.removeprefix('Absent').strip(' ()')
            absent.append(f'{name} – {reason}' if reason else name)
        else:
            (present if status else unrecorded).append(name)
    words = f"{', '.join(present) or '—'} | Absent: {'; '.join(absent) or 'none'}"
    return f"{words} | Not recorded: {', '.join(unrecorded)}" if unrecorded else words


def _squad(meeting, minutes, texts) -> list:
    facts = {row['label']: row['value'] for row in minutes['summary']}
    bullets = {section['key']: section['bullets'] for section in minutes['sections']}
    topic_type = next((key for key, label in TeamMeetingDetail.TOPIC_CHOICES if label == facts.get('Topic type')), None)
    topics = [section for section in texts if section['key'].startswith('topic_')]
    chosen = [section for section in topics if section['key'] == f'topic_{topic_type}']
    agenda = [section for section in texts if section not in topics] + (chosen or topics[:1])
    rows = []
    for number, section in enumerate(agenda, 1):
        hint, time = _split_minutes(section['hint'])
        words = []
        if section in topics:
            if not chosen:
                hint = ' / '.join(_split_minutes(topic['hint'])[0] for topic in topics)
            if topic_type:
                words.append(_paragraph(f'Selected: {dict(TeamMeetingDetail.TOPIC_CHOICES).get(topic_type)}'))
            words += [_paragraph(f'{label}: {facts[label]}') for label in ('Topic', 'Team pulse') if label in facts]
        rows.append([
            [_paragraph(f"{number}. {section['heading']}{time}", bold=True)], hint,
            words + _bullets(bullets.get(section['key'], []))])
    frequency = minutes['frequency'] or '—'
    due = meeting.minutes_due_at and f'{meeting.minutes_due_at.astimezone(business_tz()):%d.%m.%Y @ %H:%M}'
    presenter = ' – '.join(facts[label] for label in ('Next presenter', 'Next topic') if label in facts)
    return [
        _paragraph('Team Meeting (30 min)', 'Title'),
        _paragraph(_names(minutes['header'])),
        _paragraph('1. Meeting Details', 'Heading1'),
        _table((3200, 6160), ['Field', 'Value'], [
            [[_paragraph(label, bold=True)], value] for label, value in (
                ('Date & Frequency', f"{_day(minutes['date'])} | {frequency}"),
                ('Attendees / Absences', _attendees(minutes['attendance'])),
                ('24-Hour Action Points Deadline', due or '—'))
        ]),
        _paragraph(
            '2. Operational Agenda (30 min — No individual "what I did yesterday" round-robins)', 'Heading1'),
        _paragraph('Note: Cover only changes, blockers, standby backup needs, and 1 rotating topic.', small=True),
        _table((2400, 3000, 3960), ['Block & Time', 'Focus (Key Question)', 'Summary & Decisions'], rows),
        _paragraph('3. Action Points & Follow-up (5 min)', 'Heading1'),
        _table(
            (3560, 1800, 1400, 1200, 1400),
            ['Action Item (include open items from last meeting)', 'Owner', 'Due Date', 'Status',
             'Escalate to PM/HR?'],
            _action_rows(minutes['action_items'], escalation=True)),
        _paragraph('Next Rotation Note (optional, 1 line)', 'Heading1'),
        '<w:p>' + _run('Next meeting: ', '<w:b/>') + _run(f"{facts.get('Next topic type', '—')} | ")
        + _run('Presenter / Topic (if Type A): ', '<w:b/>') + _run(presenter or '—') + '</w:p>',
    ]


def _tasks(meeting, minutes) -> list:
    """The employee's copy of a 1-on-1: what was done and what comes next."""
    parts = [
        _paragraph('1-on-1', 'Title'),
        _paragraph(' · '.join(
            f'{label}: {minutes["header"][key]}'
            for label, key in (('Manager', 'manager'), ('Line Manager', 'line_manager'))
            if minutes['header'].get(key))),
        _paragraph(_day(minutes['date'])),
    ]
    for heading, items in zip(('Done', 'Next action points'), split_tasks(minutes['action_items'])):
        parts.append(_paragraph(heading, 'Heading2'))
        parts.append(_table(
            (4560, 2000, 1500, 1300), ['Action Item', 'Owner', 'Due Date', 'Status'],
            _action_rows(items, escalation=False)) if items else _paragraph('None.'))
    return parts


def _private(confidential) -> list:
    risk = confidential and confidential.attrition_risk and confidential.get_attrition_risk_display()
    escalation = 'No'
    if confidential and confidential.escalation_needed:
        details = ', '.join(part for part in (
            confidential.escalation_topic,
            confidential.escalation_date and _day(confidential.escalation_date)) if part)
        escalation = f'Yes – {details}' if details else 'Yes'
    return [
        _paragraph('Block 2: LM Private Notes (Confidential — DO NOT include in standard MoM)', 'Heading1'),
        *_bullets([
            f"Retention / Attrition Risk: {risk or '—'}",
            f"Key Signals / Drivers (if any): {(confidential and confidential.key_signals) or '—'}",
            f'Separate confidential escalation to PM/HBPR needed? {escalation}',
        ]),
    ]


# Title size (half points), block heading size and colour, as each template has them.
_HEADINGS = {'one_on_one': (32, 23, '1e3a8a'), 'team_meeting': (30, 22, '0f172a')}


def _styles(meeting_type) -> str:
    title_size, block_size, block_color = _HEADINGS[meeting_type]

    def style(code, name, size, color, *, before=0, after=0, default=False):
        flag = ' w:default="1"' if default else ''
        return (
            f'<w:style w:type="paragraph" w:styleId="{code}"{flag}>'
            f'<w:name w:val="{name}"/><w:pPr>{"" if default else "<w:keepNext/>"}'
            f'<w:spacing w:before="{before}" w:after="{after}" w:line="276" w:lineRule="auto"/></w:pPr>'
            # Word falls back to its own sans font where Inter is not installed; none is embedded.
            f'<w:rPr><w:rFonts w:ascii="Inter" w:hAnsi="Inter" w:cs="Inter"/>'
            f'{"" if default else "<w:b/>"}<w:color w:val="{color}"/><w:sz w:val="{size}"/></w:rPr></w:style>')

    return (
        f'{_DECLARATION}<w:styles {_NAMESPACE}>'
        + style('Normal', 'Normal', 19, '334155', default=True)
        + style('Title', 'Title', title_size, '0f172a', before=480, after=120)
        + style('Heading1', 'heading 1', block_size, block_color, before=480, after=120)
        + style('Heading2', 'heading 2', 20, '1e293b', before=360, after=80)
        + '</w:styles>')


def build_docx(meeting, minutes, *, private=False, confidential=None) -> bytes:
    """``minutes`` is the reader's ``shared_view``. ``private`` adds Block 2 of a 1-on-1."""
    if minutes.get('tasks_only'):
        parts = _tasks(meeting, minutes)
    else:
        layout = {'one_on_one': _one_on_one, 'team_meeting': _squad}[minutes['meeting_type']]
        parts = layout(meeting, minutes, texts_of(meeting)['sections'])
    if private:
        parts += _private(confidential)
    files = {
        '[Content_Types].xml': (
            f'<Types xmlns="{_PACKAGE}/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            f'<Override PartName="/word/document.xml" ContentType="{_WORD}.document.main+xml"/>'
            f'<Override PartName="/word/styles.xml" ContentType="{_WORD}.styles+xml"/>'
            f'<Override PartName="/word/fontTable.xml" ContentType="{_WORD}.fontTable+xml"/></Types>'),
        '_rels/.rels': (
            f'<Relationships xmlns="{_PACKAGE}/relationships">'
            f'<Relationship Id="rId1" Type="{_OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>'),
        'word/_rels/document.xml.rels': (
            f'<Relationships xmlns="{_PACKAGE}/relationships">'
            f'<Relationship Id="rId1" Type="{_OFFICE}/styles" Target="styles.xml"/>'
            f'<Relationship Id="rId2" Type="{_OFFICE}/fontTable" Target="fontTable.xml"/></Relationships>'),
        # The templates embed Inter; this file does not. Where it is missing, a sans font stands in.
        'word/fontTable.xml': (
            f'<w:fonts {_NAMESPACE}><w:font w:name="Inter"><w:altName w:val="Arial"/>'
            '<w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font></w:fonts>'),
    }
    files = {name: _DECLARATION + text for name, text in files.items()}
    files['word/document.xml'] = (
        f'{_DECLARATION}<w:document {_NAMESPACE}><w:body>{"".join(parts)}{_PAGE}</w:body></w:document>')
    files['word/styles.xml'] = _styles(minutes['meeting_type'])
    output = BytesIO()
    with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
        for name, text in files.items():
            archive.writestr(name, text)
    return output.getvalue()
