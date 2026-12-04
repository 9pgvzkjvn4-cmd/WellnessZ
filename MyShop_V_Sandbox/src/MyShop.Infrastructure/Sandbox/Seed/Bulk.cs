using System.Data;
using Microsoft.Data.SqlClient;

namespace MyShop.Infrastructure.Sandbox.Seed;

/// <summary>SqlBulkCopy helper. Constraints are checked and triggers fired, so bulk-seeded rows obey the same rules as API writes.</summary>
internal sealed class Bulk(string table, params (string Name, Type Type)[] columns)
{
    private readonly DataTable _t = Build(columns);
    public int Count => _t.Rows.Count;

    private static DataTable Build((string Name, Type Type)[] columns)
    {
        var t = new DataTable();
        foreach (var (n, ty) in columns) t.Columns.Add(n, Nullable.GetUnderlyingType(ty) ?? ty).AllowDBNull = true;
        return t;
    }

    public void Add(params object?[] values) => _t.Rows.Add(values.Select(v => v ?? DBNull.Value).ToArray());

    public async Task WriteAsync(SqlConnection c, SqlTransaction tx, CancellationToken ct = default)
    {
        if (_t.Rows.Count == 0) return;
        using var bc = new SqlBulkCopy(c, SqlBulkCopyOptions.CheckConstraints | SqlBulkCopyOptions.FireTriggers, tx)
        {
            DestinationTableName = table, BatchSize = 5000, BulkCopyTimeout = 300,
        };
        foreach (DataColumn col in _t.Columns) bc.ColumnMappings.Add(col.ColumnName, col.ColumnName);
        await bc.WriteToServerAsync(_t, ct);
    }
}
