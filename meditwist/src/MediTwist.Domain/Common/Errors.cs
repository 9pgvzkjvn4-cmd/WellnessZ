namespace MediTwist.Domain.Common;

/// <summary>A broken business rule. The API answers 400.</summary>
public class RuleViolationException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

/// <summary>The caller may not do this. The API answers 403.</summary>
public sealed class ForbiddenException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

/// <summary>The thing does not exist for this caller. The API answers 404.</summary>
public sealed class NotFoundException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

/// <summary>Too many attempts. The API answers 429.</summary>
public sealed class TooManyAttemptsException(string message) : Exception(message);
