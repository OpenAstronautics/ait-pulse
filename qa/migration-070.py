"""Synthetic v0.6.6 workspace migration acceptance; no desktop or user data."""
import ast
from contextlib import closing
import copy
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
import types
import uuid


APP = Path(__file__).resolve().parents[1] / 'app'
sys.path.insert(0, str(APP))
import field  # noqa: E402 - used by extracted legacy verifier
import paper  # noqa: E402
import session_store  # noqa: E402
from paper import SECTIONS, STATES, fresh, team_options, txt  # noqa: E402
from plans import Plans  # noqa: E402


# Load only the pure v0.6.x state factories and validator. Importing user/server.py
# would start its HTTPS listener, so the existing lifecycle QA uses this approach.
cfg = types.SimpleNamespace(demo=False)
tree = ast.parse((Path(__file__).resolve().parents[1] / 'user/server.py').read_text('utf-8-sig'))
tree.body = [
    node for node in tree.body
    if (isinstance(node, ast.Assign) and len(node.targets) == 1
        and isinstance(node.targets[0], ast.Name) and node.targets[0].id == 'MODES')
    or (isinstance(node, ast.FunctionDef)
        and node.name in {'encode', 'now', 'defaults', 'newstate', 'normalize', 'verify'})
]
exec(compile(tree, 'user/server.py', 'exec'))


def legacy_state(*, populated, kind='live'):
    state = newstate()
    state.update(sid=uuid.uuid4().hex, kind=kind, removed=[])
    plan = state['plan']
    plan.update(day='2030-04-05', model='SYNTHETIC', place='TEST LAB', title='Synthetic legacy plan')
    if populated:
        plan['tasks'] = [dict(
            source=1, id='synthetic-task-1', name='Synthetic completed task',
            team='A', note='Synthetic fixture', group='', minutes=30,
            start=9 * 60, status=4, short='',
            actual='2030-04-05 09:00:00', done='2030-04-05 09:30:00',
        )]
    verify(plan)
    assert 'lifecycle' not in state
    return state


def make_legacy(path, *, populated):
    live = legacy_state(populated=populated)
    archived = legacy_state(populated=True, kind='old')
    archived['rev'] = 7
    draft = legacy_state(populated=True, kind='draft')
    draft['rev'] = 2
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript('''
            CREATE TABLE versions(rev INTEGER PRIMARY KEY,payload TEXT NOT NULL);
            CREATE TABLE archives(rev INTEGER PRIMARY KEY,day TEXT,updated TEXT,number INTEGER,payload TEXT);
            CREATE TABLE shelf(sid TEXT PRIMARY KEY,kind TEXT,payload TEXT);
        ''')
        pack = lambda state: json.dumps(state, ensure_ascii=False, separators=(',', ':'))
        db.execute('INSERT INTO versions VALUES(?,?)', (live['rev'], pack(live)))
        db.execute('INSERT INTO archives VALUES(?,?,?,?,?)',
                   (archived['rev'], archived['plan']['day'], archived['updated'], 1, pack(archived)))
        db.execute('INSERT INTO shelf VALUES(?,?,?)', (draft['sid'], 'draft', pack(draft)))
    return live, archived, draft


def table(db, name):
    return db.execute('SELECT * FROM ' + name + ' ORDER BY 1').fetchall()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_case(parent, *, populated):
    folder = parent / ('populated' if populated else 'empty')
    folder.mkdir()
    old = folder / 'pulse.sqlite'
    live, archived, draft = make_legacy(old, populated=populated)
    old_hash = digest(old)
    with closing(sqlite3.connect(f'{old.as_uri()}?mode=ro', uri=True)) as db:
        old_archive = table(db, 'archives')
        old_shelf = table(db, 'shelf')
        old_versions = table(db, 'versions')

    with closing(session_store.database(folder, verify)) as db:
        assert (folder / 'catalog.sqlite').is_file()
        assert db.execute('PRAGMA integrity_check(1)').fetchone() == ('ok',)
        assert table(db, 'archives') == old_archive
        assert table(db, 'shelf') == old_shelf
        assert table(db, 'versions') == old_versions
        plans = Plans(db, newstate, verify, lambda *_: None)
        state = plans.live
        assert state['sid'] == live['sid'] and state['plan'] == live['plan']
        assert state['lifecycle']['phase'] == ('running' if populated else 'idle')
        assert state['lifecycle']['legacy'] is populated
        assert state['lifecycle']['startedAt'] is None
        assert state['lifecycle']['endedAt'] is None
        assert plans.get(draft['sid'])['plan'] == draft['plan']
        assert json.loads(table(db, 'archives')[0][-1])['plan'] == archived['plan']
        recorded = folder / 'sessions' / (live['sid'] + '.sqlite')
        if populated:
            assert recorded.is_file()
            run = session_store.read_session(recorded, verify_all=True)
            assert len(run['frames']) == 1
            assert run['snapshot']['plan']['tasks'][0]['done'] == '2030-04-05 09:30:00'
            assert run['snapshot']['lifecycle']['legacy'] is True
            run_hash = digest(recorded)
        else:
            assert not recorded.exists()
            assert not list((folder / 'sessions').glob('*.sqlite'))

    assert digest(old) == old_hash
    with closing(sqlite3.connect(f'{old.as_uri()}?mode=ro', uri=True)) as db:
        assert table(db, 'versions') == old_versions
        assert table(db, 'archives') == old_archive
        assert table(db, 'shelf') == old_shelf

    # Reopening must not create a second frame or modify the legacy backup.
    with closing(session_store.database(folder, verify)) as db:
        plans = Plans(db, newstate, verify, lambda *_: None)
        assert plans.live['sid'] == live['sid']
        assert plans.live['lifecycle']['phase'] == ('running' if populated else 'idle')
        assert table(db, 'archives') == old_archive
        assert table(db, 'shelf') == old_shelf
        if populated:
            assert digest(recorded) == run_hash
            assert len(session_store.read_session(recorded, verify_all=True)['frames']) == 1
    assert digest(old) == old_hash


with tempfile.TemporaryDirectory(prefix='pulse-070-migrate-') as temporary:
    root = Path(temporary)
    check_case(root, populated=False)
    check_case(root, populated=True)
print('PASS synthetic v0.6.6 empty/populated migration, archived data, read-only original hash, restart')
