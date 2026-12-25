"""Check the session manager's startup boundary without any installed profile."""
import json
import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import Mock, patch

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root / 'user'), str(root / 'app')]
from bridge import Bridge
from field import validate_view

with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, LOCALAPPDATA=tmp):
    folder = Path(tmp) / 'AIT-Pulse' / 'UserServer'
    folder.mkdir(parents=True)
    descriptor = folder / 'manager.json'
    manager = Bridge(folder, 'manager')
    manager.call = Mock()
    assert manager.service('readiness') == dict(ready=False, phase='initializing')
    manager.call.assert_not_called()
    descriptor.write_text(json.dumps(dict(host='127.0.0.1', port=12345)), 'utf8')
    manager.call.side_effect = ConnectionRefusedError()
    assert manager.service('readiness') == dict(ready=False, phase='waiting')
    manager.call.side_effect = None
    manager.call.return_value = dict(role='viewer')
    try:
        manager.service('readiness')
    except PermissionError:
        pass
    else:
        raise AssertionError('Non-admin session accepted')
    manager.call.return_value = dict(role='admin', person='Synthetic')
    assert manager.service('readiness') == dict(ready=True, phase='ready')
    assert all(c.args == ('/api/me',) for c in manager.call.call_args_list)
    for role in ['control', 'standalone']:
        try:
            Bridge(folder, role).service('readiness')
        except PermissionError:
            continue
        raise AssertionError('Readiness exposed to a terminal')

assert validate_view({'showCurve': True, 'overviewHours': 12, 'hours': 3}) == {'overviewHours': 12, 'hours': 3}
for value in [-1, 25, True, 1.5]:
    try:
        validate_view({'overviewHours': value})
    except ValueError:
        continue
    raise AssertionError('Invalid overview range accepted')
print('Session startup phases, role separation and display migration PASS')
