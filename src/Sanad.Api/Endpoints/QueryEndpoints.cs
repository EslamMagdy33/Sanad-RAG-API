
using Sanad.Api.Extensions;
using Sanad.Application.Interfaces;
using Sanad.Application.Query;
using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sanad.Api.Endpoints;

public static class QueryEndpoints
{
    private static readonly JsonSerializerOptions SseJson = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    public static IEndpointRouteBuilder MapQueryEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost("/api/query", Ask).WithTags("Query").RequireAuthorization();
        return app;
    }

    private static async Task<IResult> Ask(
        QueryRequest request, ClaimsPrincipal user, IQueryService queries,
        HttpContext http, ILoggerFactory loggers, CancellationToken ct)
    {
        // الجزء الأول (تحقق + embedding + بحث) قبل ما نبدأ الـ stream، عشان نقدر نرجّع status code حقيقي
        Sanad.Application.Common.Result<IAsyncEnumerable<QueryEvent>> result;
        try
        {
            result = await queries.AskAsync(user.GetUserId(), request.Question, request.DocumentId, ct);
        }
        catch (OperationCanceledException)
        {
            return Results.Empty;
        }
        catch (Exception ex)
        {
            loggers.CreateLogger("Query").LogError(ex, "Query preparation failed");
            return Results.Problem(
                title: "الخدمة الذكية غير متاحة الآن، حاول بعد قليل",
                statusCode: StatusCodes.Status503ServiceUnavailable,
                extensions: new Dictionary<string, object?> { ["code"] = "ai.unavailable" });
        }

        if (!result.IsSuccess) return result.Error!.ToProblem();

        http.Response.Headers.ContentType = "text/event-stream";
        http.Response.Headers.CacheControl = "no-cache";
        http.Response.Headers["X-Accel-Buffering"] = "no";   // لو في الـ production ورا nginx

        await foreach (var ev in result.Value.WithCancellation(ct))
        {
            var json = JsonSerializer.Serialize(ev, SseJson);
            await http.Response.WriteAsync($"data: {json}\n\n", ct);
            await http.Response.Body.FlushAsync(ct);
        }

        return Results.Empty;
    }
}