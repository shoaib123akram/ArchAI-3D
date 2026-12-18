"""Optional vision inference using an existing, loopback-only Ollama service."""
from base64 import b64encode
import json
import os
import re
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from customization import ComponentError, SCHEMAS, component_values

class StayOnLoopback(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def model_name(variable="ARCHAI_LOCAL_VISION_MODEL"):
    model = os.getenv(variable, "")
    if re.fullmatch(r"[a-zA-Z0-9_.-]+(?::[a-zA-Z0-9_.-]+)?", model) and "cloud" not in model.lower():
        return model
    return None

def translate_requirements(message):
    model = model_name("ARCHAI_LOCAL_CHAT_MODEL")
    if not model:
        return None
    if ":" not in model:
        model += ":latest"
    schema = {"type": "object", "properties": {"commands": {"type": "array", "items": {"type": "string"}}},
              "required": ["commands"], "additionalProperties": False}
    try:
        if not any(item.get("name") == model and item.get("size", 0) > 0 for item in local_api("/api/tags")["models"]):
            return None
        info = local_api("/api/show", {"model": model})
        if info.get("remote_model") or info.get("remote_host"):
            return None
        response = local_api("/api/chat", {"model": model, "stream": False, "format": schema, "messages": [
            {"role": "system", "content": "Translate English or Roman Urdu architectural requests into short English design commands. "
             "Keep all provided values, units, rooms, and storey names. Split independent requirements across commands. "
             "Do not invent requirements, dimensions or inferred permissions. Return an empty list for unclear requests. "
             "Examples: set 3 floors, plot 30 by 60 feet, set first floor 3 bedrooms, move gate south, show full building tour."},
            {"role": "user", "content": message}]}, timeout=40)
        commands = json.loads(response["message"]["content"])["commands"]
        if isinstance(commands, list) and 1 <= len(commands) <= 12 and all(isinstance(c, str) and 0 < len(c) <= 210 for c in commands):
            return "; ".join(commands)
    except (URLError, OSError, ValueError, KeyError, TypeError):
        return None
    return None

def local_api(path, payload=None, timeout=4):
    opener = build_opener(ProxyHandler({}), StayOnLoopback())
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request("http://127.0.0.1:11434" + path, data=data, headers={"Content-Type": "application/json"})
    with opener.open(request, timeout=timeout) as response:
        return json.loads(response.read(512 * 1024))

def local_model_suggestions(kind, image):
    model = model_name()
    if not model:
        raise ComponentError("A local vision model is not configured. The browser analysis and manual editor are available.")
    if ":" not in model:
        model += ":latest"
    rules = SCHEMAS[kind]
    fields = {"color": {"type": "string", "pattern": "^#[0-9a-fA-F]{6}$"}}
    for key in ("material", "style", "shape", "pattern"):
        if key in rules:
            fields[key] = {"type": "string", "enum": list(rules[key]["options"])}
    schema = {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
    try:
        existing = local_api("/api/tags")
        if not any(record.get("name") == model and record.get("size", 0) > 0 for record in existing["models"]):
            raise ComponentError("The configured vision model is not installed locally in Ollama.")
        settings = local_api("/api/show", {"model": model})
        if "vision" not in settings.get("capabilities", []) or settings.get("remote_model") or settings.get("remote_host"):
            raise ComponentError("Choose a locally installed Ollama model with vision capability.")
        response = local_api("/api/chat", {
            "model": model, "stream": False, "format": schema,
            "messages": [{"role": "user", "content": f"Estimate visible characteristics of this architectural {kind}. "
                "Use the closest options in this schema and estimate a six-digit hex color. "
                "Do not infer dimensions or opening mechanisms. " + json.dumps(schema),
                "images": [b64encode(image).decode("ascii")]}],
        }, timeout=65)
        return component_values(kind, json.loads(response["message"]["content"]))
    except ComponentError:
        raise
    except (URLError, OSError, ValueError, KeyError, TypeError) as error:
        raise ComponentError("The loopback vision model is unavailable or returned unusable settings. Use browser analysis or manual controls.") from error
