namespace RateThings.Api.Models;

public enum UserRole
{
    User,
    Admin,
}

public class UserDocument
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string PasswordHash { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public string? ImageUrl { get; set; }
    public UserRole Role { get; set; } = UserRole.User;

    // Defaults true (not false) so existing documents - which predate this field and
    // therefore lack it entirely - deserialize as already-approved. Only Register
    // explicitly sets this false for new signups.
    public bool IsApproved { get; set; } = true;

    // Private to this user - never exposed through any endpoint that returns other users.
    // May hold ids of topics since deleted or no longer visible; those simply never match.
    public List<string> FavoriteTopicIds { get; set; } = new();

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
