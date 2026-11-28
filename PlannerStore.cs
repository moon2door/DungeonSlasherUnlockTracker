using System.Text.Json;

internal sealed class PlannerStore(string path)
{
    private readonly object _gate = new();
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    internal PlannerPreferences Read()
    {
        lock (_gate)
        {
            try
            {
                var preferences = JsonSerializer.Deserialize<PlannerPreferences>(File.ReadAllBytes(path), Options);
                return preferences is { Goals: not null } ? preferences : throw new JsonException();
            }
            catch (FileNotFoundException)
            {
                return new PlannerPreferences([], null);
            }
        }
    }

    internal PlannerPreferences Change(PlannerChange change, ProgressReader reader)
    {
        lock (_gate)
        {
            PlannerPreferences current = Read();
            var goals = new HashSet<string>(current.Goals, StringComparer.Ordinal);
            Party? party = current.Party;
            switch (change.Action)
            {
                case "add" or "remove" when change.Keys is { Length: <= 1024 } keys && keys.All(reader.HasGoal):
                    if (change.Action == "add") goals.UnionWith(keys);
                    else goals.ExceptWith(keys);
                    break;
                case "clear":
                    goals.Clear();
                    break;
                case "party" when change.Party is { } selected && reader.HasParty(selected):
                    party = selected;
                    break;
                default:
                    throw new ArgumentException("목표 또는 출전 구성을 확인해 주세요.");
            }

            var updated = new PlannerPreferences(goals.ToArray(), party);
            string temporary = path + ".tmp";
            File.WriteAllBytes(temporary, JsonSerializer.SerializeToUtf8Bytes(updated, Options));
            File.Move(temporary, path, overwrite: true);
            return updated;
        }
    }
}

internal sealed record PlannerChange(string Action, string[]? Keys, Party? Party);
internal sealed record PlannerPreferences(string[] Goals, Party? Party);
internal sealed record Party(string Character, int Weapon, int? Pet);
