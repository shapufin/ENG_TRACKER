"""How the plugin writes a person's name."""


def display_name(user) -> str | None:
    """The full name, else the username; None when there is nobody."""
    return (user.get_full_name() or user.username) if user else None
