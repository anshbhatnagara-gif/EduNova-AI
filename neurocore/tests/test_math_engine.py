import pytest
from pydantic import ValidationError

from app.engines.math_engine import MathValidationError, process_math_request
from app.schemas.engines import MathRequest


def test_math_engine_arithmetic_evaluation() -> None:
    res = process_math_request(
        MathRequest(expression="2 + 3 * sqrt(16) - factorial(3)", operation="evaluate")
    )
    assert res.result == "8"
    assert res.numeric_value == 8.0

    sci = process_math_request(
        MathRequest(expression="1e-3 * 5000", operation="evaluate")
    )
    assert sci.numeric_value == 5.0


def test_math_engine_symbolic_simplification() -> None:
    rational = process_math_request(
        MathRequest(expression="(x^2 - 1)/(x - 1)", operation="simplify")
    )
    assert rational.result == "x + 1"
    assert rational.variables == ["x"]

    identity = process_math_request(
        MathRequest(expression="sin(x)^2 + cos(x)^2", operation="simplify")
    )
    assert identity.result == "1"

    expansion = process_math_request(
        MathRequest(
            expression="(a + b)^2 - (a^2 + 2ab + b^2)".replace("2ab", "2*a*b"),
            operation="simplify",
        )
    )
    assert expansion.result == "0"


def test_math_engine_equation_solving() -> None:
    linear = process_math_request(
        MathRequest(expression="2x + 3 = 11", operation="solve", variable="x")
    )
    assert linear.solutions == ["4"]
    assert linear.result == "4"

    quadratic = process_math_request(
        MathRequest(expression="t^2 - 5t + 6 = 0", operation="solve", variable="t")
    )
    assert quadratic.solutions == ["2", "3"]


@pytest.mark.parametrize(
    "unsafe_expr",
    [
        "__import__('os').system('echo pwned')",
        "eval('1+1')",
        "exec('x=1')",
        "open('secret.txt')",
        "(lambda x: x)(5)",
        "x.__class__",
        "[i for i in range(5)]",
        "2 ** 9999",
        "factorial(200)",
        "10 / 0",
        "sqrt + 1",
    ],
)
def test_math_engine_rejects_unsafe_or_invalid_expressions(unsafe_expr: str) -> None:
    with pytest.raises(MathValidationError):
        process_math_request(MathRequest(expression=unsafe_expr, operation="simplify"))


def test_math_engine_enforces_input_limits() -> None:
    with pytest.raises(ValidationError):
        MathRequest(expression="1+" * 150, operation="evaluate")

    with pytest.raises(MathValidationError):
        process_math_request(MathRequest(expression="   ", operation="evaluate"))

    with pytest.raises(MathValidationError):
        process_math_request(
            MathRequest(expression="x + 1", operation="evaluate")
        )
