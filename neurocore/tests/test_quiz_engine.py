from app.engines.quiz_engine import score_mcq_quiz, shuffle_quiz_questions
from app.schemas.engines import (
    QuizQuestionInput,
    QuizScoreRequest,
    QuizShuffleRequest,
)


SAMPLE_QUESTIONS = [
    QuizQuestionInput(
        id="q1",
        question="What powers ATP synthase?",
        options=["Proton gradient", "Sodium pump", "Osmosis", "Diffusion"],
        correct_answer="Proton gradient",
        topic="Bioenergetics",
    ),
    QuizQuestionInput(
        id="q2",
        question="Derivative of x^2?",
        options=["2x", "x", "x^3/3", "2"],
        correct_answer="2x",
        topic="Calculus",
    ),
    QuizQuestionInput(
        id="q3",
        question="Integral of cos(x)?",
        options=["sin(x)", "-sin(x)", "cos(x)", "tan(x)"],
        correct_answer="sin(x)",
        topic="Calculus",
    ),
]


def test_shuffle_quiz_questions_is_reproducible_with_seed() -> None:
    req = QuizShuffleRequest(
        questions=SAMPLE_QUESTIONS,
        shuffle_questions=True,
        shuffle_options=True,
        seed=42,
    )
    res1 = shuffle_quiz_questions(req)
    res2 = shuffle_quiz_questions(req)

    assert [q.id for q in res1.questions] == [q.id for q in res2.questions]
    assert [q.options for q in res1.questions] == [q.options for q in res2.questions]
    assert res1.question_count == 3
    for q in res1.questions:
        assert q.correct_answer in q.options


def test_score_mcq_quiz_and_topic_breakdown() -> None:
    res = score_mcq_quiz(
        QuizScoreRequest(
            questions=SAMPLE_QUESTIONS,
            answers={
                "q1": "  proton gradient  ",
                "q2": "2x",
                "q3": "wrong",
            },
        )
    )

    assert res.total_questions == 3
    assert res.correct_count == 2
    assert res.incorrect_count == 1
    assert res.unanswered_count == 0
    assert res.score_percentage == 66.67

    topics = {item.topic: item for item in res.topic_breakdown}
    assert topics["Calculus"].accuracy_percentage == 50.0
    assert topics["Bioenergetics"].accuracy_percentage == 100.0
    assert res.topic_breakdown[0].topic == "Calculus"


def test_score_mcq_quiz_tracks_unanswered_items() -> None:
    res = score_mcq_quiz(QuizScoreRequest(questions=SAMPLE_QUESTIONS, answers={}))
    assert res.correct_count == 0
    assert res.incorrect_count == 0
    assert res.unanswered_count == 3
    assert res.score_percentage == 0.0
