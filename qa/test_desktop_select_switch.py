"""wisdom#21: the desktop-select switch is declared off by default, linked to its issue, and reaches the reader."""
import json
import os
import tempfile
import unittest
from pathlib import Path


class DesktopSelectSwitch(unittest.TestCase):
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

    def test_declared_off_and_linked(self):
        sw = next(s for s in self.server.SWITCHES if s['id'] == 'desktop-select-no-autosave')
        self.assertIs(sw['default'], False)
        self.assertIn('humanitylabs-org/wisdom#21', sw['issues'])
        self.assertEqual(self.server.reader_switches()['desktop-select-no-autosave'], False)

    def test_reader_sees_the_box_state(self):
        Path(self.tmp.name, 'switches.json').write_text(json.dumps({'desktop-select-no-autosave': True}))
        self.assertIs(self.server.reader_switches()['desktop-select-no-autosave'], True)

    def test_reader_gates_on_the_switch(self):
        js = Path(__file__).resolve().parents[1].joinpath('static/wisdom.js').read_text()
        self.assertIn("data?.switches?.['desktop-select-no-autosave']===true", js)
        self.assertIn('if(n>=HL_MIN&&!keep)commit(', js)
        self.assertIn('if(cur.pending&&!cur.keep)commit(', js)


if __name__ == '__main__':
    unittest.main()
