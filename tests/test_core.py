import unittest
from evolab.genome import Genome, Role, baseline
from evolab.tasks import make_suite, Task
from evolab.evaluator import Evaluator, score_task
from evolab.evolve import run, primary_chain, attribution
from evolab.holdout import holdout_check
from evolab.cli import build_report


class Core(unittest.TestCase):
    def test_suite_deterministic(self):
        self.assertEqual(make_suite(1), make_suite(1))
        self.assertNotEqual(make_suite(1), make_suite(2))

    def test_scorer_rewards_matching_tool_and_directive(self):
        t = Task("x", "math", 2)
        plain = Genome((Role("a", "math"),), 3, 400)
        good = Genome((Role("a", "math", ("step_by_step",), ("calc",)),), 3, 400)
        self.assertGreater(score_task(good, t)[0], score_task(plain, t)[0])

    def test_budget_truncates(self):
        t = Task("x", "math", 4)
        g = Genome((Role("a", "math", ("step_by_step",), ("calc",)),), 5, 100)
        self.assertEqual(score_task(g, t)[0], 0.0)

    def test_no_solver_scores_zero(self):
        self.assertEqual(score_task(Genome((Role("r", "review"),), 3, 400), Task("x", "code", 1)), (0.0, 0))

    def test_cost_billed_once_per_genome(self):
        ev = Evaluator(make_suite(1, 4))
        ev.evaluate(baseline()); c = ev.total_cost
        ev.evaluate(baseline())
        self.assertEqual((ev.evals, ev.total_cost), (1, c))
        self.assertGreater(c, 0)

    def test_seeded_run_reproducible(self):
        a, b = run(3, 8, 4), run(3, 8, 4)
        self.assertEqual(a.best.genome, b.best.genome)
        self.assertEqual(a.history, b.history)

    def test_evolution_improves(self):
        r = run(7, 12, 8)
        self.assertGreater(r.history[-1][1], r.history[0][1])

    def test_attribution_telescopes(self):
        r = run(7, 12, 8)
        chain = primary_chain(r)
        total = sum(v for v in attribution(r).values())
        self.assertAlmostEqual(chain[0].fitness + total, r.best.fitness, places=9)

    def test_holdout_beats_baseline(self):
        h = holdout_check(run(7, 12, 8))
        self.assertTrue(h["generalizes"])

    def test_report_serializable(self):
        import json
        json.dumps(build_report(run(2, 6, 3)))


if __name__ == "__main__":
    unittest.main()
