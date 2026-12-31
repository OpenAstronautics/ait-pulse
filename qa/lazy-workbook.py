"""Exercise delayed spreadsheet loading and its three outputs using only synthetic data."""
from pathlib import Path
import io
import sys
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
import paper
import bridge
import center

assert "openpyxl" not in sys.modules
state = dict(plan=paper.sample())
for mode in ("list", "result", "handover"):
    data = paper.excel(state, mode)
    assert zipfile.is_zipfile(io.BytesIO(data))
    if mode == "list":
        parsed = paper.parse(data)
        assert len(parsed["tasks"]) == len(state["plan"]["tasks"])
print("PASS no openpyxl at boot, synthetic list round-trip, result and handover")
