using MediTwist.Domain.Common;

namespace MediTwist.Domain.Governance;

public enum ChangeStatus { Draft, Submitted, Approved, Rejected, Published }

/// <summary>
/// The governance rules. A looser change needs a rationale of at least 20 characters and one more
/// approval than the rule. Nobody approves their own change. Each approver decides once.
/// </summary>
public static class ChangeRules
{
    public const int MinimumRationaleLength = 20;

    public static int RequiredApprovals(int ruleApprovals, ChangeClass classification) =>
        classification == ChangeClass.Looser ? ruleApprovals + 1 : ruleApprovals;

    public static void EnsureRationale(ChangeClass classification, string? rationale)
    {
        if (classification == ChangeClass.Looser && (rationale?.Trim().Length ?? 0) < MinimumRationaleLength)
            throw new RuleViolationException("change.rationale",
                $"A looser change needs a rationale of at least {MinimumRationaleLength} characters.");
    }

    public static void EnsureCanSubmit(ChangeStatus status, string authorUserId, string userId)
    {
        if (status != ChangeStatus.Draft) throw new RuleViolationException("change.status", "Only a draft can be submitted.");
        if (authorUserId != userId) throw new ForbiddenException("change.notAuthor", "Only the author can submit a change.");
    }

    public static void EnsureCanDecide(ChangeStatus status, string authorUserId, string approverUserId, IEnumerable<string> earlierApprovers)
    {
        if (string.Equals(authorUserId, approverUserId, StringComparison.Ordinal))
            throw new ForbiddenException("change.selfApproval", "You cannot approve a change you wrote. Another approver must decide.");
        if (status != ChangeStatus.Submitted)
            throw new RuleViolationException("change.status", "Only a submitted change can be decided.");
        if (earlierApprovers.Contains(approverUserId, StringComparer.Ordinal))
            throw new RuleViolationException("change.alreadyDecided", "You have already decided on this change.");
    }

    /// <summary>The status after a decision: rejected at once, approved when enough approvals.</summary>
    public static ChangeStatus AfterDecision(bool approve, int approvalsIncludingThis, int required) =>
        !approve ? ChangeStatus.Rejected
        : approvalsIncludingThis >= required ? ChangeStatus.Approved
        : ChangeStatus.Submitted;

    public static void EnsureCanPublish(ChangeStatus status, int approvals, int required)
    {
        if (status != ChangeStatus.Approved || approvals < required)
            throw new RuleViolationException("change.notApproved", $"This change needs {required} approvals before it can be published ({approvals} so far).");
    }
}
