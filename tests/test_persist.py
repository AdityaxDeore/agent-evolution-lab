import json, tempfile, unittest, pathlib
from evolab.cli import build_report, main
from evolab.evaluator import FnScorer, score_task, Evaluator, TOY
from evolab.evolve import run
from evolab.genome import baseline
from evolab.tasks import make_suite
from evolab.persist import save_run, load_run, compare_runs, render_compare


class Scorer(unittest.TestCase):
    def test_default_is_toy_and_unchanged(self):
        ev = Evaluator(make_suite(1))
        self.assertIs(ev.scorer, TOY)
        g = baseline()
        self.assertEqual(ev.evaluate(g).per_task, tuple(score_task(g, t) for t in ev.tasks))
        # default and explicit toy runs are identical
        a, b = run(7, 8, 3), run(7, 8, 3, scorer=TOY)
        self.assertEqual(a.history, b.history)

    def test_custom_scorer_is_used_end_to_end(self):
        calls = []
        def fn(g, t):
            calls.append(1)
            return 0.5, 10
        res = run(3, 6, 2, scorer=FnScorer(fn, "const"))
        self.assertTrue(calls)
        self.assertEqual(res.evaluator.scorer.name, "const")
        r = build_report(res)  # holdout + ablation go through the same scorer
        self.assertAlmostEqual(r["holdout"]["held_gain"], 0.0)


class Persist(unittest.TestCase):
    def setUp(self):
        self.d = pathlib.Path(tempfile.mkdtemp())

    def test_roundtrip(self):
        r = build_report(run(7, 8, 3))
        save_run(self.d / "sub" / "a.json", r, "toy", 8, 3)
        doc = load_run(self.d / "sub" / "a.json")
        self.assertEqual(doc["report"], json.loads(json.dumps(r)))
        self.assertEqual((doc["scorer"], doc["pop"], doc["generations"]), ("toy", 8, 3))

    def test_load_rejects_bad_files(self):
        (self.d / "x.json").write_text('{"format": "other"}')
        (self.d / "y.json").write_text(json.dumps({"format": "evolab-run/1", "report": {}}))
        for n in ("x.json", "y.json"):
            with self.assertRaises(ValueError):
                load_run(self.d / n)

    def test_compare(self):
        ra, rb = build_report(run(7, 8, 3)), build_report(run(8, 8, 3))
        a, b = save_run(self.d / "a.json", ra), save_run(self.d / "b.json", rb, "other")
        self.assertEqual(compare_runs(a, a)["held_gain"], 0.0)
        c = compare_runs(a, b)
        self.assertAlmostEqual(c["best_fitness"], rb["best"]["fitness"] - ra["best"]["fitness"])
        self.assertFalse(c["same_scorer"])
        self.assertIn("WARNING", render_compare(c))

    def test_cli_save_and_compare(self):
        for s in (7, 8):
            main(["--seed", str(s), "--pop", "6", "--generations", "2", "--save", str(self.d / f"{s}.json")])
        main(["--compare", str(self.d / "7.json"), str(self.d / "8.json")])
        self.assertTrue(load_run(self.d / "8.json")["report"]["seed"] == 8)


if __name__ == "__main__":
    unittest.main()
