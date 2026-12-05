"""Small text scans written without regular expressions that can backtrack (Sonar S8786): each one reads the text once."""
from itertools import groupby


def labels(text: str) -> dict[str, str]:
    """« a="x",b="y\\"z" » -> {"a": "x", "b": 'y\\"z'}: Prometheus labels, read character by character (an escaped quote stays in its value)."""
    out, i, n = {}, 0, len(text)
    while (eq := text.find('="', i)) >= 0:
        key, j, val = text[i:eq].strip(" ,"), eq + 2, []
        while j < n and text[j] != '"':
            step = 2 if text[j] == "\\" else 1
            val.append(text[j:j + step])
            j += step
        out[key] = "".join(val)
        i = j + 1
    return out


def _digits_end(text: str, i: int) -> int:
    while i < len(text) and text[i].isdecimal():
        i += 1
    return i


def numbers_then(text: str, decimals: bool = False) -> list[tuple[str, str]]:
    """Each number of `text` (digits, and « .digits » when `decimals`) with the letters right after it, blanks between allowed:
    « 2 days 3h » gives [("2", "days"), ("3", "h")]; "" when no letter follows."""
    out, i, n = [], 0, len(text)
    while i < n:
        if not text[i].isdecimal():
            i += 1
            continue
        j = _digits_end(text, i)
        if decimals and text[j:j + 1] == "." and text[j + 1:j + 2].isdecimal():
            j = _digits_end(text, j + 1)
        k = j
        while k < n and text[k].isspace():
            k += 1
        e = k
        while e < n and text[e].isalpha():
            e += 1
        out.append((text[i:j], text[k:e]))
        i = j
    return out


def runs(text: str) -> list[str]:
    """`text` cut into runs of digits and runs of other characters, blanks dropped: « 14h:12m:38s » gives ["14", "h:", "12", "m:", "38", "s"]."""
    def kind(c: str) -> str:
        if c.isdecimal():
            return "digit"
        return "blank" if c.isspace() else "other"
    return ["".join(g) for k, g in groupby(text, kind) if k != "blank"]


def _word_char(c: str) -> bool:
    return c.isalnum() or c == "_"


def header_params(text: str) -> dict[str, str]:
    """`key="value"` and `key=value` pairs of a header such as a Digest challenge, in order (a later key wins), keys as written."""
    out, i, n = {}, 0, len(text)
    while i < n:
        if not _word_char(text[i]):
            i += 1
            continue
        j = i
        while j < n and _word_char(text[j]):
            j += 1
        if text[j:j + 1] != "=":
            i = j
            continue
        value, end = _param_value(text, j + 1)
        if value is not None:
            out[text[i:j]] = value
        i = max(end, j + 1)
    return out


def _param_value(text: str, k: int) -> tuple[str | None, int]:
    """The value of a header parameter that starts at k (« "quoted" » or a bare run up to a blank or a comma) and where it ends; None when empty."""
    if text[k:k + 1] == '"' and (close := text.find('"', k + 1)) >= 0:
        return text[k + 1:close], close + 1
    e = k
    while e < len(text) and not text[e].isspace() and text[e] != ",":
        e += 1
    return (text[k:e] if e > k else None), e
