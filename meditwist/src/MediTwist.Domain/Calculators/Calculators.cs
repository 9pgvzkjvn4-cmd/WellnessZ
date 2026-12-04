using MediTwist.Domain.Common;

namespace MediTwist.Domain.Calculators;

public sealed record CalculatorInfo(string Code, string Name, string Formula, string ResultUnit, IReadOnlyList<string> Inputs);

/// <summary>
/// Illustrative calculators as pure functions. Non-numeric, zero and negative inputs are refused.
/// Results are not rounded: rounding is for display only.
/// </summary>
public static class Calculators
{
    public static readonly IReadOnlyList<CalculatorInfo> All =
    [
        new("bmi", "Body mass index (illustrative)", "weight (kg) ÷ height (m)²", "kg/m²", ["weightKg", "heightM"]),
        new("map", "Mean arterial pressure (illustrative)", "(systolic + 2 × diastolic) ÷ 3", "mmHg", ["systolic", "diastolic"]),
        new("bsa", "Body surface area, Mosteller (illustrative)", "√( height (cm) × weight (kg) ÷ 3600 )", "m²", ["heightCm", "weightKg"])
    ];

    public static double BodyMassIndex(double weightKg, double heightM)
    {
        Positive(weightKg, "weight"); Positive(heightM, "height");
        return weightKg / (heightM * heightM);
    }

    public static double MeanArterialPressure(double systolic, double diastolic)
    {
        Positive(systolic, "systolic"); Positive(diastolic, "diastolic");
        return (systolic + 2 * diastolic) / 3;
    }

    public static double BodySurfaceAreaMosteller(double heightCm, double weightKg)
    {
        Positive(heightCm, "height"); Positive(weightKg, "weight");
        return Math.Sqrt(heightCm * weightKg / 3600);
    }

    public static double Compute(string code, IReadOnlyDictionary<string, double> inputs)
    {
        double In(string name) => inputs.TryGetValue(name, out var v) ? v
            : throw new RuleViolationException("calculator.input", $"{name} is required.");
        return code switch
        {
            "bmi" => BodyMassIndex(In("weightKg"), In("heightM")),
            "map" => MeanArterialPressure(In("systolic"), In("diastolic")),
            "bsa" => BodySurfaceAreaMosteller(In("heightCm"), In("weightKg")),
            _ => throw new NotFoundException("calculator.unknown", $"There is no calculator {code}.")
        };
    }

    private static void Positive(double value, string name)
    {
        if (double.IsNaN(value) || double.IsInfinity(value) || value <= 0)
            throw new RuleViolationException("calculator.input", $"{name} must be a number greater than zero.");
    }
}
