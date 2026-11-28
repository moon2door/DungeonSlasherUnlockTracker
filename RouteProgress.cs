using System.Globalization;
using System.Text.Json;

internal sealed record RouteProgress(
    Dictionary<string, CharacterProgress> Characters,
    int[] Pets,
    Dictionary<string, int> Counters,
    string? LastCharacter)
{
    internal static RouteProgress Read(JsonElement save, EquipmentCatalog catalog)
    {
        JsonElement Value(string name) => Field(Field(save, name), "value");

        var characters = new Dictionary<string, CharacterProgress>();
        JsonElement characterData = Value("CharacterData");
        foreach (CharacterEquipment character in catalog.Characters)
        {
            JsonElement data = Field(characterData, character.Id);
            if (data.ValueKind != JsonValueKind.Object) continue;

            JsonElement owned = Field(data, "weaponUnlocks");
            int[] weapons = character.Weapons
                .Where(weapon => weapon.Id == 0 || Field(owned, weapon.Id.ToString(CultureInfo.InvariantCulture)).ValueKind == JsonValueKind.True)
                .Select(weapon => weapon.Id).ToArray();
            bool unlocked = character.Id == "Knight" || Field(data, "unlocked").ValueKind == JsonValueKind.True;
            characters[character.Id] = new CharacterProgress(unlocked, Number(Field(data, "level")) ?? 1, weapons);
        }

        JsonElement petData = Value("PetUnlockData");
        int[] pets = petData.ValueKind == JsonValueKind.Array
            ? petData.EnumerateArray().Select(Number).OfType<int>().Distinct().ToArray()
            : [];

        var counters = new Dictionary<string, int>();
        foreach (JsonProperty item in save.EnumerateObject())
        {
            if (!item.Name.StartsWith("count", StringComparison.Ordinal)
                && !item.Name.StartsWith("checkArtifact", StringComparison.Ordinal)) continue;
            JsonElement value = Field(item.Value, "value");
            int? count = value.ValueKind switch
            {
                JsonValueKind.True => 1,
                JsonValueKind.False => 0,
                _ => Number(value),
            };
            if (count is >= 0) counters[item.Name] = count.Value;
        }

        string? lastCharacter = Number(Value("lastPlayingCharactor")) is int index
            && index >= 0 && index < catalog.Characters.Length ? catalog.Characters[index].Id : null;
        return new RouteProgress(characters, pets, counters, lastCharacter);
    }

    private static JsonElement Field(JsonElement element, string key) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(key, out JsonElement value) ? value : default;

    private static int? Number(JsonElement element) =>
        element.ValueKind == JsonValueKind.Number && element.TryGetInt32(out int value) ? value : null;
}

internal sealed record CharacterProgress(bool Unlocked, int Level, int[] Weapons);
internal sealed record EquipmentCatalog(CharacterEquipment[] Characters, EquipmentItem[] Pets);
internal sealed record CharacterEquipment(string Id, string Name, string Passive, EquipmentItem[] Weapons);
internal sealed record EquipmentItem(int Id, string Name, Dictionary<string, int> Tags);
