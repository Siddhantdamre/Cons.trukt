"""Unit handling and the unparsed-measurement guard (added after the v3 blind stress test)."""

import json
from pathlib import Path

import pytest

from cons_trukt.models.hazard_classifier import NaiveBayesHazardClassifier
from cons_trukt.safety import SafeHazardPredictor
from cons_trukt.vision.hazards import HazardAnalyzer
from tests.test_safety import _predictor

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("The cut slope measures about 12 degrees.", 21.3),
        ("The embankment is graded at 2H:1V.", 50.0),
        ("Fill slopes are 1.5H:1V along the line.", 66.7),
        ("Survey shows a 1 in 5 grade across the pad.", 20.0),
        ("The survey records a grade of eighteen percent.", 18.0),
        ("Ground slopes at twenty-two percent above the road.", 22.0),
    ],
)
def test_slope_units_are_converted_to_percent(text: str, expected: float) -> None:
    values = HazardAnalyzer()._slope_percentages(" ".join(text.upper().split()))
    assert values and values[0] == pytest.approx(expected, abs=0.1)


def test_degrees_need_slope_context() -> None:
    assert HazardAnalyzer()._slope_percentages("THE CRANE BOOM WORKS AT A 20 DEGREE ANGLE.") == []


def test_metric_trench_depth_counts_as_deep() -> None:
    report = HazardAnalyzer().analyze("A 2 m deep trench is open with no shoring or trench box.")
    assert report.level == "High"


def test_shallow_metric_trench_is_not_flagged_as_deep() -> None:
    report = HazardAnalyzer().analyze("A 0.6 m utility trench with stable walls is planned.")
    assert report.level == "Low"


def test_classifier_cannot_accept_text_with_an_unread_measurement() -> None:
    # A slope word next to a number in a unit no rule reads: escalate, never guess.
    decision = _predictor().assess("The grade behind the pad is 1 on 3 according to the survey.")
    assert decision.disposition == "escalate"


def test_measured_low_grade_is_accepted_as_low() -> None:
    decision = _predictor().assess("The driveway grade is four percent from end to end.")
    assert decision.disposition == "accept" and decision.label == "Low"


def test_v3_sets_have_no_unsafe_high_to_low() -> None:
    lines = (ROOT / "benchmarks/hazard_v2/train.jsonl").read_text().splitlines()
    train = [(row["text"], row["label"]) for row in map(json.loads, lines)]
    predictor = SafeHazardPredictor(NaiveBayesHazardClassifier().fit(train))
    for name in ("stress.jsonl", "heldout.jsonl"):
        for line in (ROOT / "benchmarks" / "hazard_v3_blind" / name).read_text().splitlines():
            case = json.loads(line)
            decision = predictor.assess(case["text"])
            if case["label"] == "High" and decision.disposition == "accept":
                assert decision.label != "Low", case["id"]
