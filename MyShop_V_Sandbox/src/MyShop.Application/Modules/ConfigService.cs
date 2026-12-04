using Dapper;
using MyShop.Domain;
using MyShop.Domain.Config;

namespace MyShop.Application.Modules;

/// <summary>R1 configuration engine: draft, validate, preview, publish (step-up), rollback. Wizard writes sections of the draft.</summary>
public sealed class DraftRow { public int Version { get; set; } public string Json { get; set; } = ""; }

public sealed class ConfigService(IDbFactory db, IClock clock, ICache cache)
{
    public async Task<object> GetAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        var versions = (await c.QueryAsync("SELECT Version, Status, Comment, CreatedBy, CreatedAt, PublishedBy, PublishedAt FROM config.TenantConfigVersion WHERE TenantId = @t ORDER BY Version DESC", new { t = ctx.TenantId })).ToList();
        var draft = await c.QuerySingleOrDefaultAsync<string>("SELECT Json FROM config.TenantConfigVersion WHERE TenantId = @t AND Status = 'Draft'", new { t = ctx.TenantId });
        var published = await c.QuerySingleOrDefaultAsync<string>("SELECT Json FROM config.TenantConfigVersion WHERE TenantId = @t AND Status = 'Published'", new { t = ctx.TenantId });
        return new
        {
            draft = draft is null ? null : TenantConfig.Parse(draft),
            draftErrors = draft is null ? [] : TenantConfigValidator.Validate(TenantConfig.Parse(draft)),
            published = published is null ? null : TenantConfig.Parse(published),
            versions,
        };
    }

    public Task<TenantConfig> GetPublishedAsync(TenantInfo tenant) =>
        cache.GetOrAddAsync($"config:{tenant.TenantId}", TimeSpan.FromSeconds(30), async () =>
        {
            await using var c = await db.OpenTenantAsync(tenant.TenantId);
            var json = await c.QuerySingleOrDefaultAsync<string>("SELECT Json FROM config.TenantConfigVersion WHERE TenantId = @t AND Status = 'Published'", new { t = tenant.TenantId })
                       ?? throw new DomainException("config_missing", "This shop has no published configuration.", 404);
            return TenantConfig.Parse(json);
        });

    /// <summary>Wizard step: replaces one section of the draft (creating the draft from the published version if needed).</summary>
    public async Task<object> SaveDraftAsync(RequestContext ctx, TenantConfig draft, string? comment)
    {
        TenantAccess.Ensure(ctx, ctx.TenantId);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var json = draft.ToJson();
        var existing = await c.QuerySingleOrDefaultAsync<int?>("SELECT Version FROM config.TenantConfigVersion WITH (UPDLOCK) WHERE TenantId = @t AND Status = 'Draft'", new { t = ctx.TenantId }, tx);
        int version;
        if (existing is { } v)
        {
            await c.ExecuteAsync("UPDATE config.TenantConfigVersion SET Json = @json, Comment = @comment, CreatedBy = @actor, CreatedAt = SYSUTCDATETIME() WHERE TenantId = @t AND Version = @v",
                new { json, comment, actor = ctx.Actor, t = ctx.TenantId, v }, tx);
            version = v;
        }
        else
        {
            version = await c.ExecuteScalarAsync<int>("SELECT ISNULL(MAX(Version), 0) + 1 FROM config.TenantConfigVersion WITH (UPDLOCK, HOLDLOCK) WHERE TenantId = @t", new { t = ctx.TenantId }, tx);
            await c.ExecuteAsync("INSERT config.TenantConfigVersion(TenantId, Version, Status, Json, Comment, CreatedBy) VALUES (@t, @version, 'Draft', @json, @comment, @actor)",
                new { t = ctx.TenantId, version, json, comment, actor = ctx.Actor }, tx);
        }
        await Audit.WriteAsync(c, tx, ctx, "config.draft.saved", "TenantConfigVersion", version, new { comment });
        await tx.CommitAsync();
        return new { version, errors = TenantConfigValidator.Validate(draft) };
    }

    public async Task<object> PublishAsync(RequestContext ctx, string? comment)
    {
        TenantAccess.EnsureStepUp(ctx, clock);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var draft = await c.QuerySingleOrDefaultAsync<DraftRow>("SELECT Version, Json FROM config.TenantConfigVersion WITH (UPDLOCK) WHERE TenantId = @t AND Status = 'Draft'", new { t = ctx.TenantId }, tx)
                    ?? throw new DomainException("no_draft", "There is no draft to publish.", 409);
        TenantConfigValidator.EnsureValid(TenantConfig.Parse(draft.Json));
        await c.ExecuteAsync("UPDATE config.TenantConfigVersion SET Status = 'Superseded' WHERE TenantId = @t AND Status = 'Published'", new { t = ctx.TenantId }, tx);
        await c.ExecuteAsync("UPDATE config.TenantConfigVersion SET Status = 'Published', PublishedBy = @actor, PublishedAt = SYSUTCDATETIME(), Comment = ISNULL(@comment, Comment) WHERE TenantId = @t AND Version = @v",
            new { actor = ctx.Actor, comment, t = ctx.TenantId, v = draft.Version }, tx);
        await Audit.WriteAsync(c, tx, ctx, "config.published", "TenantConfigVersion", draft.Version, new { comment });
        await tx.CommitAsync();
        cache.Remove($"config:{ctx.TenantId}");
        return new { published = draft.Version };
    }

    public async Task<object> RollbackAsync(RequestContext ctx, int toVersion)
    {
        TenantAccess.EnsureStepUp(ctx, clock);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var json = await c.QuerySingleOrDefaultAsync<string>("SELECT Json FROM config.TenantConfigVersion WHERE TenantId = @t AND Version = @toVersion AND Status <> 'Draft'", new { t = ctx.TenantId, toVersion }, tx)
                   ?? throw new NotFoundException($"Version {toVersion}");
        await c.ExecuteAsync("DELETE config.TenantConfigVersion WHERE TenantId = @t AND Status = 'Draft'", new { t = ctx.TenantId }, tx);
        await c.ExecuteAsync("UPDATE config.TenantConfigVersion SET Status = 'Superseded' WHERE TenantId = @t AND Status = 'Published'", new { t = ctx.TenantId }, tx);
        var version = await c.ExecuteScalarAsync<int>("SELECT ISNULL(MAX(Version), 0) + 1 FROM config.TenantConfigVersion WHERE TenantId = @t", new { t = ctx.TenantId }, tx);
        await c.ExecuteAsync("INSERT config.TenantConfigVersion(TenantId, Version, Status, Json, Comment, CreatedBy, PublishedBy, PublishedAt) VALUES (@t, @version, 'Published', @json, @comment, @actor, @actor, SYSUTCDATETIME())",
            new { t = ctx.TenantId, version, json, comment = $"Rollback to version {toVersion}", actor = ctx.Actor }, tx);
        await Audit.WriteAsync(c, tx, ctx, "config.rolledback", "TenantConfigVersion", version, new { toVersion });
        await tx.CommitAsync();
        cache.Remove($"config:{ctx.TenantId}");
        return new { published = version, rolledBackTo = toVersion };
    }
}
