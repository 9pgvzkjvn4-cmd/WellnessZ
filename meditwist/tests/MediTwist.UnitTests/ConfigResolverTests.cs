using MediTwist.Domain.Common;
using MediTwist.Domain.Configuration;

namespace MediTwist.UnitTests;

public class ConfigResolverTests
{
    private static readonly ConfigKeyDefinition Voice = new("voice.speed", "Listen speed", "number", ConfigLayer.Universal, ConfigLayer.User);
    private static readonly ConfigKeyDefinition Phone = new("escalation.onCallPhone", "On call", "phone", ConfigLayer.Site, ConfigLayer.Department);
    private static ConfigCandidate C(ConfigLayer l, string v, bool locked = false) => new(l, "*", v, locked, "test");

    [Fact]
    public void Most_specific_value_wins()
    {
        var r = ConfigResolver.Resolve(Voice, [C(ConfigLayer.Universal, "1.0"), C(ConfigLayer.Organisation, "0.9"), C(ConfigLayer.User, "1.5")]);
        Assert.Equal("1.5", r.ValueJson);
        Assert.Equal(ConfigLayer.User, r.SourceLayer);
        Assert.Empty(r.IgnoredOverrides);
    }

    [Fact]
    public void Lock_makes_lower_overrides_ignored_with_reason()
    {
        var r = ConfigResolver.Resolve(Voice, [C(ConfigLayer.Universal, "1.0"), C(ConfigLayer.Organisation, "0.9", locked: true), C(ConfigLayer.User, "1.5")]);
        Assert.Equal("0.9", r.ValueJson);
        Assert.True(r.IsLocked);
        Assert.Equal(ConfigLayer.Organisation, r.LockedAt);
        var ignored = Assert.Single(r.IgnoredOverrides);
        Assert.Equal(ConfigLayer.User, ignored.Layer);
        Assert.Contains("Locked at the Organisation layer", ignored.Reason);
    }

    [Fact]
    public void Values_outside_the_key_layers_are_ignored()
    {
        var r = ConfigResolver.Resolve(Phone, [C(ConfigLayer.Universal, "\"+00 1\""), C(ConfigLayer.Site, "\"+00 2\""), C(ConfigLayer.User, "\"+00 3\"")]);
        Assert.Equal("\"+00 2\"", r.ValueJson);
        Assert.Contains("may only be set from Site to Department", Assert.Single(r.IgnoredOverrides).Reason);
    }

    [Fact]
    public void Missing_universal_default_is_refused() =>
        Assert.Throws<RuleViolationException>(() => ConfigResolver.Resolve(Voice, [C(ConfigLayer.Organisation, "1.0")]));

    [Fact]
    public void Writing_below_a_lock_is_refused() =>
        Assert.Throws<RuleViolationException>(() => ConfigResolver.EnsureWritable(Voice, ConfigLayer.User, "1.2",
            [C(ConfigLayer.Universal, "1.0"), C(ConfigLayer.Organisation, "0.9", locked: true)]));

    [Theory]
    [InlineData("0.4")]
    [InlineData("2.5")]
    [InlineData("\"fast\"")]
    public void Voice_speed_out_of_range_or_wrong_type_is_refused(string json) =>
        Assert.Throws<RuleViolationException>(() => ConfigValueValidator.Validate(Voice, json));

    [Fact]
    public void Language_list_accepts_only_supported_languages()
    {
        var langs = new ConfigKeyDefinition("locale.enabledLanguages", "", "stringList", ConfigLayer.Country, ConfigLayer.Site);
        ConfigValueValidator.Validate(langs, "[\"en\",\"hi\",\"ar\"]");
        Assert.Throws<RuleViolationException>(() => ConfigValueValidator.Validate(langs, "[\"en\",\"fr\"]"));
    }

    [Theory]
    [InlineData("#0B6B57", "#0B6B57")]
    [InlineData("#FFFF00", "#0B6B57")]   // yellow on white is unreadable: replaced by the safe default
    [InlineData("not-a-colour", "#0B6B57")]
    public void Primary_colour_keeps_contrast(string input, string expected) => Assert.Equal(expected, ColourContrast.SafePrimary(input));

    [Fact]
    public void Contrast_ratio_matches_wcag() => Assert.InRange(ColourContrast.RatioAgainstWhite("#000000"), 20.9, 21.1);
}
