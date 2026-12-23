"""Privacy projection for leave exposed under Project Manager authority."""


def redact_pm_leave_notes(data, leave, today):
    """Preserve the response shape while withholding notes outside the PM contract."""
    if leave.request_type == 'sick' or leave.status != 'pending' or leave.end_date < today:
        data['reason'] = ''
    data['rejection_reason'] = ''
    return data
