using RateThings.Api.Models;

namespace RateThings.Api.Repositories;

public interface IUserRepository
{
    Task<UserDocument?> GetByDisplayNameAsync(string displayName);
    Task<UserDocument?> GetByIdAsync(string id);
    Task<List<UserDocument>> SearchByDisplayNameAsync(string query, string excludeUserId);
    Task<List<UserDocument>> GetPendingApprovalAsync();
    Task<bool> AnyAdminExistsAsync();
    Task<UserDocument> CreateAsync(UserDocument user);
    Task<UserDocument> UpdateAsync(UserDocument user);

    /// <summary>Adds or removes one favorite topic. Returns false if the user doesn't exist.</summary>
    Task<bool> SetFavoriteTopicAsync(string userId, string topicId, bool isFavorite);

    Task DeleteAsync(string id);
}
