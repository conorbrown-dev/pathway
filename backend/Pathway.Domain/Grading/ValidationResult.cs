namespace Pathway.Domain;

public record CodeReview(string Summary, string[] Suggestions);
/// <summary>One part of an exercise (usually one function the learner wrote) and how its checks went.</summary>
public record CheckResult(string Name, bool Passed, int? Line, string[] Details, int PassingChecks, int TotalChecks);
public record ValidationResult(bool Passed, int PassingTests, int TotalTests, string Feedback, string? NextLessonSlug, CodeReview? CodeReview = null, string? WorkedSolution = null, CircuitReading? CircuitReading = null, CheckResult[]? Checks = null);
