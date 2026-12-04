using System.Net;

namespace MediTwist.IntegrationTests;

/// <summary>Own factory, so the rate limiter starts empty.</summary>
public class EntryProtectionTests
{
    [Fact]
    public async Task Wrong_codes_get_401_and_the_sixth_attempt_in_a_minute_gets_429()
    {
        await using var f = new SandboxFactory();
        using var b = f.NewBrowser();
        await b.RefreshTokenAsync();
        for (var i = 0; i < 5; i++)
        {
            var r = await b.PostAsync("/sandbox/enter", new { code = "nosuchworkspace-ABCD-EFGH-JKMN", noticeAccepted = true });
            Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode);
        }
        var sixth = await b.PostAsync("/sandbox/enter", new { code = "nosuchworkspace-ABCD-EFGH-JKMN", noticeAccepted = true });
        Assert.Equal(HttpStatusCode.TooManyRequests, sixth.StatusCode);
        Assert.Contains("sandbox.rateLimited", await sixth.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task The_sandbox_notice_must_be_accepted()
    {
        await using var f = new SandboxFactory();
        using var b = f.NewBrowser();
        await b.RefreshTokenAsync();
        var r = await b.PostAsync("/sandbox/enter", new { code = f.AdminCode, noticeAccepted = false });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }
}
