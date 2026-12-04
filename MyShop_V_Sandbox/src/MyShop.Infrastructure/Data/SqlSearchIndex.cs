using System.Data.Common;
using System.Text;
using Dapper;
using MyShop.Application;

namespace MyShop.Infrastructure.Data;

/// <summary>ISearchIndex sandbox adapter: SQL Server full-text (CONTAINSTABLE, prefix terms) with a LIKE fallback.</summary>
public sealed class SqlSearchIndex(bool fullText) : ISearchIndex
{
    public bool IsFullText => fullText;

    public async Task<IReadOnlyList<(string Gtin, int Rank)>> SearchAsync(DbConnection conn, string query, int max)
    {
        var words = query.Split([' ', ',', ';', '"', '\'', '(', ')', '*', '&', '|', '!', '~', '-'], StringSplitOptions.RemoveEmptyEntries).Where(w => w.Length > 0).Take(6).ToArray();
        if (words.Length == 0) return [];
        if (words.Length == 1 && words[0].All(char.IsAsciiDigit) && words[0].Length >= 8)
            return [(words[0].PadLeft(14, '0'), 1000)];
        if (fullText)
        {
            var sb = new StringBuilder();
            for (var i = 0; i < words.Length; i++) { if (i > 0) sb.Append(" AND "); sb.Append('"').Append(words[i]).Append("*\""); }
            var rows = await conn.QueryAsync<(string, int)>("SELECT TOP (@max) [KEY], [RANK] FROM CONTAINSTABLE(catalog.Product, (Name, Brand, Description), @q) ORDER BY [RANK] DESC",
                new { max, q = sb.ToString() });
            return rows.ToList();
        }
        var like = await conn.QueryAsync<(string, int)>(@"SELECT TOP (@max) Gtin, CASE WHEN Name LIKE @w0 THEN 2 ELSE 1 END FROM catalog.Product
            WHERE (SELECT COUNT(*) FROM OPENJSON(@words) w WHERE Name LIKE '%' + w.value + '%' OR Brand LIKE '%' + w.value + '%') = @n",
            new { max, w0 = words[0] + "%", words = System.Text.Json.JsonSerializer.Serialize(words), n = words.Length });
        return like.ToList();
    }

    public static async Task<bool> DetectAsync(string connectionString)
    {
        await using var c = new Microsoft.Data.SqlClient.SqlConnection(connectionString);
        await c.OpenAsync();
        return await c.ExecuteScalarAsync<int>("SELECT CAST(OBJECTPROPERTY(OBJECT_ID('catalog.Product'), 'TableHasActiveFulltextIndex') AS int)") == 1;
    }
}
