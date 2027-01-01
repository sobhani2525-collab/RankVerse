"""Build canonical same-site campaign URLs; never accept an open redirect."""
import re
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlsplit, urlunsplit

SITE_ORIGIN = "https://cinemagozin.ir"
UTM_KEYS = ("utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term")
CODE_PATTERN = r"[a-z0-9][a-z0-9-]{2,39}"
_BAD = re.compile(r"[\x00-\x1f\x7f\\]")
_BAD_PERCENT = re.compile(r"%(?![0-9a-fA-F]{2})")


def campaign_url(destination: str, utm: dict[str, str | None]) -> str:
    destination = destination.strip()
    if not destination or _BAD.search(destination) or _BAD_PERCENT.search(destination):
        raise ValueError("آدرس مقصد معتبر نیست")
    try:
        parsed = urlsplit(destination)
    except ValueError:
        raise ValueError("آدرس مقصد معتبر نیست") from None
    if parsed.scheme or parsed.netloc:
        if parsed.scheme != "https" or parsed.netloc.lower() not in ("cinemagozin.ir", "www.cinemagozin.ir"):
            raise ValueError("مقصد باید روی دامنهٔ سینماگُزین باشد")
    elif not destination.startswith("/") or destination.startswith("//"):
        raise ValueError("آدرس کامل یا مسیر داخلی سایت را وارد کنید")
    path = parsed.path or "/"
    decoded = unquote(path)
    # Encoded separators, dot segments and recursive short links are not allowed.
    if (not path.startswith("/") or decoded.startswith("//") or _BAD.search(decoded)
            or re.search(r"%2f|%5c|%25", path, re.I)
            or any(p in (".", "..") for p in decoded.split("/"))
            or decoded.split("/")[1].lower() in ("s", "admin", "api")):
        raise ValueError("مسیر مقصد مجاز نیست")
    if _BAD.search(unquote(parsed.query)) or _BAD.search(unquote(parsed.fragment)):
        raise ValueError("آدرس مقصد معتبر نیست")
    params = parse_qsl(parsed.query, keep_blank_values=True)
    for key in UTM_KEYS:
        value = (utm.get(key) or "").strip()
        if value:
            if _BAD.search(value):
                raise ValueError("مقدار UTM معتبر نیست")
            params = [(k, v) for k, v in params if k.lower() != key]
            params.append((key, value))
    result = urlunsplit(("https", "cinemagozin.ir", quote(path, safe="/%:@!$&'()*+,;=-._~"),
                         urlencode(params), quote(parsed.fragment, safe="/%?:@!$&'()*+,;=-._~")))
    if len(result) > 4096:
        raise ValueError("آدرس نهایی بیش از حد طولانی است")
    return result
