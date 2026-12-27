import json, pathlib, re, shutil, subprocess, unittest
from evolab.evolve import run, primary_chain, attribution
from evolab.export import export_run, build, render, DEFAULT_SEEDS

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "apps/web/data/runs.js"


class Export(unittest.TestCase):
    def test_run_export_matches_engine(self):
        r, res = export_run(7), run(7, 12, 8)
        self.assertEqual(r["chain"], [n.id for n in primary_chain(res)])
        self.assertEqual(r["best"], res.best.id)
        self.assertEqual(len(r["nodes"]), len(res.nodes))
        self.assertEqual(r["total_cost"], res.evaluator.total_cost)
        for k, v in attribution(res).items():
            self.assertAlmostEqual(r["attribution_by_kind"][k], v, places=5)

    def test_generations_are_consistent(self):
        r = export_run(3)
        by = {n["id"]: n for n in r["nodes"]}
        self.assertEqual(len(r["gens"]), r["generations"] + 1)
        costs = [g["cost"] for g in r["gens"]]
        self.assertEqual(costs, sorted(costs))
        for g in r["gens"]:
            self.assertEqual(len(g["pop"]), r["pop"])
            self.assertAlmostEqual(by[g["leader"]]["fitness"], max(by[i]["fitness"] for i in g["pop"]), places=9)
            self.assertIn(str(g["leader"]), r["holdout"])
        for n in r["nodes"]:  # deltas telescope against the fitter parent
            if n["primary"] is not None:
                self.assertAlmostEqual(n["fitness"] - by[n["primary"]]["fitness"], sum(s["delta"] for s in n["steps"]), places=4)

    def test_deterministic_and_multi_seed(self):
        a, b = build((7, 3), proof_seeds=(7, 3)), build((7, 3), proof_seeds=(7, 3))
        self.assertEqual(render(a), render(b))
        self.assertEqual([s["seed"] for s in a["summary"]], [7, 3])

    def test_panel_fields_present(self):
        """The ablation + multi-seed panels read these keys; renaming one must fail here, not in the browser."""
        d = build((7, 3), proof_seeds=(7, 3))
        for r in d["runs"]:
            a = r["ablation"]
            self.assertEqual(a["node"], r["best"])
            for k in ("by_kind", "final_held", "sum_delta", "sum_loss_train", "steps"):
                self.assertIn(k, a)
            for s in a["steps"]:
                for k in ("gen", "node", "op", "status", "loss_train", "loss_held"):
                    self.assertIn(k, s)
            self.assertEqual(sum(v["n"] for v in a["by_kind"].values()), len(a["steps"]))
        m = d["multiseed"]
        self.assertEqual(m["n"], 2)
        self.assertEqual([p["seed"] for p in m["per_seed"]], [7, 3])
        for k in ("mean", "sem", "std", "min", "max", "ci_lo", "ci_hi"):
            self.assertIn(k, m["held_gain"])
        for v in m["ablation_by_kind"].values():
            for k in ("mean_loss_held", "n", "seeds"):
                self.assertIn(k, v)

    def test_committed_data_is_fresh(self):
        """apps/web/data/runs.js must equal a regeneration; run `python3 -m evolab.export` if this fails."""
        self.assertEqual(DATA.read_text(), render(build(DEFAULT_SEEDS)))

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_web_core_against_python_truth(self):
        p = subprocess.run(["node", str(ROOT / "apps/web/test/core.test.js")], capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)


if __name__ == "__main__":
    unittest.main()
