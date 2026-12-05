import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPOS = ['study-apps-benchmark', 'tonghap-crawling', 'academy-system-crawler', 'Program-Crawling']
SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'build_program_catalog.py'

class CatalogSyncTest(unittest.TestCase):
    def test_rebuild_replaces_deleted_documents_and_records_source_revision(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); sources = root / 'sources'; site = root / 'site'
            (root / 'scripts').mkdir(); site.mkdir(); sources.mkdir()
            shutil.copy(SCRIPT, root / 'scripts' / SCRIPT.name)
            for name in REPOS:
                repo = sources / name; repo.mkdir()
                subprocess.run(['git', 'init', '-q'], cwd=repo, check=True)
                subprocess.run(['git', 'config', 'user.email', 'test@example.com'], cwd=repo, check=True)
                subprocess.run(['git', 'config', 'user.name', 'Test'], cwd=repo, check=True)
                (repo / 'one.html').write_text('<title>First</title><p>source body</p>', encoding='utf-8')
                subprocess.run(['git', 'add', '.'], cwd=repo, check=True)
                subprocess.run(['git', 'commit', '-qm', 'first'], cwd=repo, check=True)
            command = [sys.executable, str(root / 'scripts' / SCRIPT.name), str(sources)]
            subprocess.run(command, check=True, capture_output=True)
            repo = sources / REPOS[0]
            subprocess.run(['git', 'rm', '-q', 'one.html'], cwd=repo, check=True)
            (repo / 'two.html').write_text('<title>Second</title><p>new body</p>', encoding='utf-8')
            subprocess.run(['git', 'add', '.'], cwd=repo, check=True)
            subprocess.run(['git', 'commit', '-qm', 'second'], cwd=repo, check=True)
            subprocess.run(command, check=True, capture_output=True)
            catalog = json.loads((site / 'program-catalog.json').read_text(encoding='utf-8'))
            index = json.loads((site / 'program-chat-index.json').read_text(encoding='utf-8'))
            self.assertFalse((site / 'program-documents' / REPOS[0] / 'one.html').exists())
            self.assertTrue((site / 'program-documents' / REPOS[0] / 'two.html').exists())
            self.assertNotIn('First', [item['title'] for item in catalog if item['repo'] == REPOS[0]])
            self.assertGreater(next(item['updated'] for item in catalog if item['repo'] == REPOS[0]), 0)
            self.assertIn('Second', [item['title'] for item in index['documents']])
            manifest = json.loads((site / 'program-source-revisions.json').read_text(encoding='utf-8'))
            sha = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=repo, text=True).strip()
            self.assertEqual(manifest[REPOS[0]], sha)

if __name__ == '__main__': unittest.main()
