using System;
using System.Collections.Generic;
using System.Data;
using System.Data.Common;

namespace StoreApi.Data;

public sealed class StoreDatabase(DbConnection connection)
{
    public IReadOnlyList<T> Query<T>(
        string sql, Func<DbDataReader, T> read, params (string Name, object Value)[] parameters)
    {
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
        {
            var parameter = command.CreateParameter();
            parameter.ParameterName = name;
            parameter.Value = value;
            command.Parameters.Add(parameter);
        }

        if (connection.State == ConnectionState.Closed)
            connection.Open();

        using var reader = command.ExecuteReader();
        var rows = new List<T>();
        while (reader.Read())
            rows.Add(read(reader));
        return rows;
    }
}
