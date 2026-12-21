import secrets
import string

ALPHABET = string.ascii_letters + string.digits  # base62


def new_code(length: int = 7) -> str:
    """Random base62 code: 62^7 ≈ 3.5 trillion combinations."""
    return "".join(secrets.choice(ALPHABET) for _ in range(length))
