"""wisdom#21: desktop selection never auto-saves, for everyone. The switch is gone and its saved value is cleared."""
import json
import os
import tempfile
import unittest
from pathlib import Path


class DesktopSelectAlwaysOn(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='wisdom-21-')
        self.old = os.environ.get('WIZARD_SWITCHES_DIR')
        os.environ['WIZARD_SWITCHES_DIR'] = self.tmp.name
        import server
        self.server = server

    def tearDown(self):
        if self.old is None:
            os.environ.pop('WIZARD_SWITCHES_DIR', None)
        else:
            os.environ['WIZARD_SWITCHES_DIR'] = self.old
        self.tmp.cleanup()

    def test_switch_removed(self):
        self.assertNotIn('desktop-select-no-autosave', [s['id'] for s in self.server.SWITCHES])
        self.assertEqual(self.server.switches_doc()['switches'], [])

    def test_stored_value_cleared(self):
        f = Path(self.tmp.name, 'switches.json')
        f.write_text(json.dumps({'desktop-select-no-autosave': True, 'other': False}))
        self.server.retire_switches()
        self.assertEqual(json.loads(f.read_text()), {'other': False})
        self.server.retire_switches()  # idempotent

    def test_reader_always_keeps_mouse_selections(self):
        js = Path(__file__).resolve().parents[1].joinpath('static/wisdom.js').read_text()
        self.assertNotIn('desktop-select-no-autosave', js)
        self.assertNotIn('deskSelect', js)
        self.assertIn('keep:mouse}', js)
        self.assertIn('if(n>=HL_MIN&&!keep)commit(', js)
        self.assertIn('if(cur.pending&&!cur.keep)commit(', js)


if __name__ == '__main__':
    unittest.main()
