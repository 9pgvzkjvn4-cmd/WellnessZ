using System.Diagnostics;
using MediTwist.Application.Sandbox;
using MediTwist.Domain.Common;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.Data.SqlClient;

namespace MediTwist.Api.Security;

public sealed record ApiError(string Title, string Code, int Status, string? TraceId);

/// <summary>Maps exceptions to { title, code, status, traceId }. Internal details are logged, never returned.</summary>
public sealed class ErrorHandler(ILogger<ErrorHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        var (status, code, title) = exception switch
        {
            RuleViolationException e => (400, e.Code, e.Message),
            ForbiddenException e => (403, e.Code, e.Message),
            NotFoundException e => (404, e.Code, e.Message),
            TooManyAttemptsException e => (429, "tooMany", e.Message),
            SandboxEntryRefusedException e => (401, "sandbox.refused", e.Message),
            AntiforgeryValidationException => (400, "antiforgery", "The request was missing a valid anti-forgery token. Reload the page and try again."),
            BadHttpRequestException e => (400, "request.invalid", e.Message),
            System.Text.Json.JsonException => (400, "request.invalid", "The request body is not valid JSON for this action."),
            SqlException { Number: 33504 } => (403, "tenant.blocked", "That change would write outside your workspace and was refused by the database."),
            SqlException { Number: 51001 } => (403, "change.selfApproval", "You cannot approve your own change."),
            SqlException { Number: 51002 } => (400, "change.state", "The change is not in a state that allows this decision."),
            SqlException { Number: 229 or 230 } => (403, "db.denied", "The database refused this action for the application login."),
            _ => (500, "server.error", "Something went wrong. The trace id identifies this error in the logs.")
        };
        if (status == 500) logger.LogError(exception, "Unhandled error");
        else logger.LogInformation("Request refused {Status} {Code}", status, code);
        http.Response.StatusCode = status;
        await http.Response.WriteAsJsonAsync(new ApiError(title, code, status, Activity.Current?.TraceId.ToString() ?? http.TraceIdentifier), ct);
        return true;
    }
}
