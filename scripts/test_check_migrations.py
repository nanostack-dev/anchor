#!/usr/bin/env python3
"""Exercise scripts/check-migrations.py on throwaway git repositories."""

import importlib.util
import subprocess
import tempfile
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("check_migrations", Path(__file__).with_name("check-migrations.py"))
check = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(check)

DIR = "apps/anchor/migrations"


class CheckMigrations(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.git("init", "-q", "-b", "main")
        self.write("000001_init.up.sql", "CREATE TABLE a (id int);\n")
        self.write("000001_init.down.sql", "DROP TABLE a;\n")
        self.commit("base")
        self.git("branch", "base")
        self.git("checkout", "-q", "-b", "change")

    def git(self, *args):
        subprocess.run(
            ["git", "-C", str(self.root), "-c", "user.name=t", "-c", "user.email=t@t", *args],
            check=True, capture_output=True,
        )

    def write(self, name, sql):
        path = self.root / DIR / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(sql)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def run_check(self):
        return check.check_history(self.root, "base") + check.check_added(self.root, "base")

    def test_a_new_plain_migration_passes(self):
        self.write("000002_b.up.sql", "ALTER TABLE a ADD COLUMN b text NOT NULL DEFAULT '';\n")
        self.commit("add")
        self.assertEqual(self.run_check(), [])

    def test_modifying_an_existing_migration_fails(self):
        self.write("000001_init.up.sql", "CREATE TABLE a (id bigint);\n")
        self.commit("edit")
        self.assertIn("modified", self.run_check()[0])

    def test_deleting_an_existing_migration_fails(self):
        (self.root / DIR / "000001_init.down.sql").unlink()
        self.commit("delete")
        self.assertIn("deleted", self.run_check()[0])

    def test_renaming_an_existing_migration_fails(self):
        self.git("mv", f"{DIR}/000001_init.up.sql", f"{DIR}/000001_start.up.sql")
        self.commit("rename")
        self.assertTrue(self.run_check())

    def test_check_trigger_and_function_in_a_new_migration_fail(self):
        for index, sql in enumerate(
            [
                "ALTER TABLE a ADD CONSTRAINT c CHECK (id > 0);",
                "CREATE TRIGGER t BEFORE UPDATE ON a FOR EACH ROW EXECUTE FUNCTION do_things();",
                "CREATE FUNCTION do_things() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql;",
            ],
            start=2,
        ):
            with self.subTest(sql=sql):
                self.write(f"{index:06d}_x.up.sql", sql + "\n")
                self.commit(f"add {index}")
                self.assertTrue(self.run_check())
                self.git("reset", "-q", "--hard", "HEAD~1")

    def test_the_updated_at_trigger_and_a_comment_mentioning_check_pass(self):
        self.write(
            "000002_c.up.sql",
            "-- no CHECK (x) here\nCREATE TRIGGER t BEFORE UPDATE ON a FOR EACH ROW "
            "EXECUTE FUNCTION update_updated_at_column();\n",
        )
        self.commit("ok")
        self.assertEqual(self.run_check(), [])


if __name__ == "__main__":
    unittest.main()
