"""Schreibt frontend/tokens.css aus design-system/tokens.json.

    python tools/build_tokens.py
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    tokens = json.loads((ROOT / "design-system/tokens.json").read_text())
    themed = [*tokens["color"]["tokens"], *tokens["shadow"]["tokens"]]
    fixed = [*tokens["spacing"]["tokens"], *tokens["radius"]["tokens"]]

    def block(selector: str, pairs: list[tuple[str, str]]) -> str:
        return f"{selector}{{\n" + "".join(f"  --{n}:{v};\n" for n, v in pairs) + "}\n"

    css = "/* Erzeugt aus design-system/tokens.json – nicht von Hand ändern. */\n"
    css += "/* Werte aus @atlaskit/tokens, (c) Atlassian Pty Ltd, Apache-2.0: atlaskit-tokens-LICENSE.txt */\n"
    css += block(":host", [(t["name"], t["value"]["light"]) for t in themed]
                 + [(t["name"], t["value"]) for t in fixed]
                 + [("font-sans", tokens["type"]["families"]["sans"])])
    css += block(":host([dark])", [(t["name"], t["value"]["dark"]) for t in themed])
    (ROOT / "custom_components/family_tasks/frontend/tokens.css").write_text(css)


if __name__ == "__main__":
    main()
