import contextlib, io, json, pathlib, tempfile, unittest
from evolab.cli import main, build_report
from evolab.evaluator import TOY
from evolab.evolve import run
from evolab.persist import load_run
from evolab.scorers import load_scorer, ScorerError, ValidatedScorer
from evolab.genome import baseline
from evolab.tasks import make_suite

EXAMPLE = str(pathlib.Path(__file__).parent.parent / "examples" / "length_scorer.py")


class Load(unittest.TestCase):
    def setUp(self):
        self.d = pathlib.Path(tempfile.mkdtemp())

    def write(self, name, body):
        f = self.d / name
        f.write_text(body)
        return str(f)

    def test_toy(self):
        self.assertIs(load_scorer("toy"), TOY)

    def test_example_loads_and_scores(self):
        sc = load_scorer(EXAMPLE)
        self.assertEqual(sc.name, "custom:length_scorer")
        s, c = sc(baseline(), make_suite(1)[0])
        self.assertTrue(0 <= s <= 1 and c >= 0)

    def test_named_attr(self):
        f = self.write("m.py", "def alt(g, t):\n    return 0.5, 1\n")
        self.assertEqual(load_scorer(f + ":alt").name, "custom:m:alt")

    def test_rejects_bare_names_and_missing(self):
        for spec in ("os", "json.dumps", "nope", str(self.d / "gone.py")):
            with self.assertRaises(ScorerError):
                load_scorer(spec)

    def test_no_callable_or_load_error(self):
        with self.assertRaises(ScorerError):
            load_scorer(self.write("a.py", "x = 1\n"))
        with self.assertRaises(ScorerError):
            load_scorer(self.write("b.py", "raise RuntimeError('boom')\n"))

    def test_no_sys_path_or_bytecode_side_effects(self):
        import sys
        before = list(sys.path)
        load_scorer(self.write("c.py", "def score(g, t):\n    return 1, 0\n"))
        self.assertEqual(sys.path, before)
        self.assertFalse((self.d / "__pycache__").exists())

    def test_output_validation(self):
        t, g = make_suite(1)[0], baseline()
        for bad in [(1.5, 1), (-0.1, 1), (0.5, -1), (float("nan"), 1), (0.5, float("inf")), (True, 1), "x", (1,), None]:
            with self.assertRaises(ScorerError, msg=repr(bad)):
                ValidatedScorer(lambda g, t, b=bad: b, "t")(g, t)
        with self.assertRaises(ScorerError):
            ValidatedScorer(lambda g, t: 1 / 0, "t")(g, t)


class Cli(unittest.TestCase):
    def test_custom_run_saves_scorer_name_and_differs(self):
        d = pathlib.Path(tempfile.mkdtemp())
        with contextlib.redirect_stdout(io.StringIO()):
            main(["--pop", "6", "--generations", "2", "--scorer", EXAMPLE, "--save", str(d / "c.json")])
            main(["--pop", "6", "--generations", "2", "--save", str(d / "t.json")])
        c, t = load_run(d / "c.json"), load_run(d / "t.json")
        self.assertEqual((c["scorer"], t["scorer"]), ("custom:length_scorer", "toy"))
        self.assertNotEqual(c["report"]["best"]["fitness"], t["report"]["best"]["fitness"])

    def test_default_unchanged(self):
        with contextlib.redirect_stdout(io.StringIO()) as o:
            main(["--pop", "6", "--generations", "2", "--json"])
        self.assertEqual(json.loads(o.getvalue()), json.loads(json.dumps(build_report(run(7, 6, 2)))))

    def test_multiseed_uses_scorer(self):
        with contextlib.redirect_stdout(io.StringIO()):
            main(["--seeds", "1,2", "--pop", "6", "--generations", "2", "--scorer", EXAMPLE])

    def test_bad_spec_exits_2_with_message(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err), self.assertRaises(SystemExit) as cm:
            main(["--scorer", "nope"])
        self.assertEqual(cm.exception.code, 2)
        self.assertIn("unknown scorer", err.getvalue())

    def test_bad_scorer_output_exits_2(self):
        f = pathlib.Path(tempfile.mkdtemp()) / "bad.py"
        f.write_text("def score(g, t):\n    return 9, 0\n")
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as cm:
            main(["--pop", "4", "--generations", "1", "--scorer", str(f)])
        self.assertEqual(cm.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
