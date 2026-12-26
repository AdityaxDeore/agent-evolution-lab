import json, unittest
from evolab.evolve import run, primary_chain
from evolab.evaluator import evaluate_once
from evolab.ablation import diff, revert, ablate
from evolab.report import multiseed


class Ablation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.res = run(7, 12, 8)

    def test_revert_inverts_every_step(self):
        """Reverting a step's edits on the genome it produced restores the genome before it."""
        chain = primary_chain(self.res)
        for ci, n in enumerate(chain):
            for si in range(len(n.steps)):
                before = n.trace[si - 1] if si else chain[ci - 1].genome
                g, ok, skip = revert(n.trace[si], diff(before, n.trace[si]))
                self.assertEqual(skip, 0)
                self.assertEqual({r.name: r for r in g.roles}, {r.name: r for r in before.roles})
                self.assertEqual((g.steps, g.budget), (before.steps, before.budget))

    def test_trace_matches_steps_and_final_genome(self):
        for n in primary_chain(self.res):
            self.assertEqual(len(n.trace), len(n.steps))
            if n.trace:
                self.assertEqual(n.trace[-1], n.genome)

    def test_last_step_loss_equals_its_delta(self):
        ab = ablate(self.res)
        last = ab["steps"][-1]
        self.assertAlmostEqual(last["loss_train"], last["delta"], places=9)

    def test_ablation_uses_fresh_evaluator(self):
        c = self.res.evaluator.total_cost
        ablate(self.res)
        self.assertEqual(self.res.evaluator.total_cost, c)

    def test_ablation_scores_match_direct_eval(self):
        ab = ablate(self.res)
        self.assertAlmostEqual(ab["final_train"], evaluate_once(self.res.best.genome, self.res.evaluator.tasks).fitness)
        json.dumps(ab)

    def test_multiseed_stats(self):
        m = multiseed((7, 3), 12, 8)
        self.assertEqual(m["n"], 2)
        g = [p["held_gain"] for p in m["per_seed"]]
        self.assertAlmostEqual(m["held_gain"]["mean"], sum(g) / 2)
        self.assertEqual(m["generalized"], sum(p["generalizes"] for p in m["per_seed"]))
        self.assertEqual(multiseed((7, 3), 12, 8), m)
        json.dumps(m)


if __name__ == "__main__":
    unittest.main()
