import os
from collections.abc import Iterator
from contextlib import contextmanager, nullcontext
from typing import Any

from fastapi import FastAPI


try:
    import logfire as _logfire
except Exception:
    _logfire = None

_configured = False


def configure_logfire(app: FastAPI) -> None:
    global _configured

    if _logfire is None:
        return

    try:
        token = os.getenv("LOGFIRE_TOKEN")
        if token:
            _logfire.configure(token=token, service_name="pulseops-ai-service")
        else:
            _logfire.configure(service_name="pulseops-ai-service", send_to_logfire=False)
        _configured = True
        _logfire.instrument_fastapi(app)
        try:
            _logfire.instrument_pydantic_ai()
        except Exception:
            return
    except Exception:
        return


@contextmanager
def span(name: str, **attributes: Any) -> Iterator[None]:
    if _logfire is None or not _configured:
        with nullcontext():
            yield
        return

    try:
        manager = _logfire.span(name, **attributes)
    except Exception:
        yield
        return

    with manager:
        yield


def warn(event: str, **attributes: Any) -> None:
    if _logfire is None or not _configured:
        return

    try:
        _logfire.warn(event, **attributes)
    except Exception:
        return
