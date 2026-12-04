using MediTwist.Domain.Common;
using MediTwist.Domain.Governance;
using MediTwist.Domain.Knowledge;

namespace MediTwist.UnitTests;

public class GovernanceTests
{
    private static PathwayDefinition Htn(string pack) =>
        PackDocument.Parse(File.ReadAllBytes(Repo.PackFile(pack))).Pathways.Single(p => p.Definition.Code == "HTN-ADULT").Definition;

    private static PathwayDefinition With(PathwayDefinition d, string path, string value) =>
        d with { Fields = d.Fields.Select(f => f.Path == path ? f with { Value = value } : f).ToList() };

    [Fact]
    public void Lower_threshold_is_stricter_when_lower_is_stricter()
    {
        var b = Htn("CARDIOLOGY-1.0.0.json");
        var c = ChangeClassifier.Classify(b, With(b, "diagnosis.clinicSystolic", "135"));
        Assert.Equal(ChangeClass.Stricter, c.Overall);
    }

    [Fact]
    public void Higher_threshold_is_looser_and_needs_rationale_and_an_extra_approval()
    {
        var b = Htn("CARDIOLOGY-1.0.0.json");
        var c = ChangeClassifier.Classify(b, With(b, "monitoring.reviewWeeks", "8"));
        Assert.Equal(ChangeClass.Looser, c.Overall);
        Assert.Equal(3, ChangeRules.RequiredApprovals(2, c.Overall));
        Assert.Throws<RuleViolationException>(() => ChangeRules.EnsureRationale(c.Overall, "too short"));
        ChangeRules.EnsureRationale(c.Overall, "Local audit supports a longer interval for stable patients.");
    }

    [Fact]
    public void Mixed_changes_take_the_loosest_class()
    {
        var b = Htn("CARDIOLOGY-1.0.0.json");
        var p = With(With(b, "diagnosis.clinicSystolic", "135"), "monitoring.reviewWeeks", "6");
        Assert.Equal(ChangeClass.Looser, ChangeClassifier.Classify(b, p).Overall);
    }

    [Fact]
    public void Drug_choice_change_is_neutral()
    {
        var b = Htn("CARDIOLOGY-1.0.0.json");
        Assert.Equal(ChangeClass.Neutral, ChangeClassifier.Classify(b, With(b, "treatment.firstLine", "lercanidipine")).Overall);
    }

    [Fact]
    public void Locked_field_cannot_be_changed()
    {
        var b = Htn("CARDIOLOGY-1.0.0.json");
        Assert.Throws<RuleViolationException>(() => ChangeClassifier.Classify(b, With(b, "interactions.check", "Skip the check.")));
    }

    [Fact]
    public void Self_approval_is_forbidden()
    {
        var e = Assert.Throws<ForbiddenException>(() => ChangeRules.EnsureCanDecide(ChangeStatus.Submitted, "sbx:a:lead", "sbx:a:lead", []));
        Assert.Equal("change.selfApproval", e.Code);
    }

    [Fact]
    public void Same_approver_cannot_decide_twice() =>
        Assert.Throws<RuleViolationException>(() => ChangeRules.EnsureCanDecide(ChangeStatus.Submitted, "a", "b", ["b"]));

    [Theory]
    [InlineData(true, 1, 2, ChangeStatus.Submitted)]
    [InlineData(true, 2, 2, ChangeStatus.Approved)]
    [InlineData(false, 1, 2, ChangeStatus.Rejected)]
    public void Status_after_decision(bool approve, int approvals, int required, ChangeStatus expected) =>
        Assert.Equal(expected, ChangeRules.AfterDecision(approve, approvals, required));

    [Fact]
    public void Publishing_needs_enough_approvals() =>
        Assert.Throws<RuleViolationException>(() => ChangeRules.EnsureCanPublish(ChangeStatus.Submitted, 1, 2));

    [Fact]
    public void Merge_takes_universal_where_local_did_not_change_and_reports_conflicts()
    {
        var baseU = Htn("CARDIOLOGY-1.0.0.json");
        var newU = Htn("CARDIOLOGY-1.1.0.json");
        var local = With(With(baseU, "diagnosis.clinicSystolic", "135"), "treatment.firstLine", "lercanidipine");
        var m = PathwayMerge.Merge(baseU, newU, local);

        var conflict = Assert.Single(m.Conflicts);
        Assert.Equal("diagnosis.clinicSystolic", conflict.Path);
        Assert.Equal("135", m.Merged.Field("diagnosis.clinicSystolic")!.Value);         // local kept, conflict listed
        Assert.Equal("lercanidipine", m.Merged.Field("treatment.firstLine")!.Value);     // local-only change kept
        Assert.Equal(newU.Field("diagnosis.evidence")!.Value, m.Merged.Field("diagnosis.evidence")!.Value); // locked: universal wins
        Assert.Contains("diagnosis.evidence", m.TakenFromUniversal);
    }
}
