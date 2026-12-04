using Dapper;

namespace MediTwist.Application.Abstractions;

/// <summary>Dapper helpers that always pass the scope's transaction.</summary>
public static class Db
{
    public static Task<IEnumerable<T>> Q<T>(this IDbScope s, string sql, object? p = null) =>
        s.Connection.QueryAsync<T>(sql, p, s.Transaction);

    public static async Task<List<T>> L<T>(this IDbScope s, string sql, object? p = null) =>
        (await s.Connection.QueryAsync<T>(sql, p, s.Transaction)).AsList();

    public static Task<T?> One<T>(this IDbScope s, string sql, object? p = null) =>
        s.Connection.QuerySingleOrDefaultAsync<T>(sql, p, s.Transaction);

    public static Task<T?> First<T>(this IDbScope s, string sql, object? p = null) =>
        s.Connection.QueryFirstOrDefaultAsync<T>(sql, p, s.Transaction);

    public static Task<int> X(this IDbScope s, string sql, object? p = null) =>
        s.Connection.ExecuteAsync(sql, p, s.Transaction);

    public static Task<T?> Scalar<T>(this IDbScope s, string sql, object? p = null) =>
        s.Connection.ExecuteScalarAsync<T>(sql, p, s.Transaction);
}
