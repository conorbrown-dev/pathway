using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

using Xunit;

namespace Pathway.Api.Tests;

/// <summary>
/// Boots the API as production does (identity provider configured) to pin the guest policy:
/// guests can answer in-process exercises and read their progress, while code exercises,
/// which start a sandbox, require sign-in. CI's browser suite runs without an identity provider and
/// cannot cover this.
/// </summary>
public sealed class GuestAccessTests : IClassFixture<GuestAccessTests.AuthConfiguredApi>
{
    public sealed class AuthConfiguredApi : WebApplicationFactory<Program>
    {
        public AuthConfiguredApi()
        {
            // Program reads these before the host is built, so they must be real configuration
            // sources rather than late overrides. No token is ever validated in these tests, so
            // the authority is never contacted.
            Environment.SetEnvironmentVariable("AUTH_AUTHORITY", "https://pathway-test.invalid/");
            Environment.SetEnvironmentVariable("AUTH_AUDIENCE", "https://api.pathway.test");
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder) =>
            builder.UseEnvironment("Production");
    }

    private readonly HttpClient client;

    public GuestAccessTests(AuthConfiguredApi api)
    {
        client = api.CreateClient();
        client.DefaultRequestHeaders.Add(LearnerIdentity.GuestHeader, $"guest-test-{Guid.NewGuid():N}"[..40]);
    }

    [Fact]
    public async Task Guest_can_submit_a_multiple_choice_answer()
    {
        var response = await client.PostAsJsonAsync("/api/submissions/validate", new { lessonSlug = "computing-machine-model", answer = "memory" });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<Dictionary<string, object>>();
        Assert.Equal("True", body!["passed"].ToString(), ignoreCase: true);
    }

    [Fact]
    public async Task Guest_code_submission_asks_for_sign_in()
    {
        var response = await client.PostAsJsonAsync("/api/submissions/validate", new { lessonSlug = "foundations-making-decisions", code = "if (age >= 13) { }" });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Guest_live_compiler_check_asks_for_sign_in()
    {
        var response = await client.PostAsJsonAsync("/api/submissions/check", new { lessonSlug = "rust-bindings-types", code = "fn main() {}" });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Live_compiler_check_is_not_offered_for_exercises_without_code()
    {
        var response = await client.PostAsJsonAsync("/api/submissions/check", new { lessonSlug = "computing-machine-model", code = "x" });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<Dictionary<string, object>>();
        Assert.Equal("False", body!["supported"].ToString(), ignoreCase: true);
    }

    [Fact]
    public async Task Guest_can_read_progress()
    {
        var response = await client.GetAsync("/api/progress");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Learning_experience_endpoints_still_require_an_account()
    {
        var response = await client.GetAsync("/api/experience/assessments/python-web/python-foundations");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
