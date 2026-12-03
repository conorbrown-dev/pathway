using System.Text.Json;
using Xunit;

namespace Pathway.Api.Tests;

public class EvaluatorResultTests
{
    [Fact]
    public void Per_function_checks_from_the_sandbox_broker_reach_the_learner()
    {
        const string brokerJson = """
            {"passed":false,"passingTests":11,"totalTests":13,"feedback":"11 of 13 checks passed. add_points needs a fix.","nextLessonSlug":null,
             "checks":[{"name":"add_points","passed":false,"line":3,"details":["`add_points(250, 10)` returned `4`, but it should be `255`."],"passingChecks":1,"totalChecks":3},
                       {"name":"midpoint","passed":true,"line":7,"details":[],"passingChecks":4,"totalChecks":4}]}
            """;
        var web = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var result = JsonSerializer.Deserialize<ValidationResult>(brokerJson, web)!;

        Assert.Equal(11, result.PassingTests);
        Assert.NotNull(result.Checks);
        Assert.Equal(["add_points", "midpoint"], result.Checks!.Select(check => check.Name));
        Assert.Equal(3, result.Checks[0].Line);
        Assert.Single(result.Checks[0].Details);

        var reviewed = result with { CodeReview = new CodeReview("ok", []) };
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(reviewed, web));
        var first = json.RootElement.GetProperty("checks")[0];
        Assert.Equal("add_points", first.GetProperty("name").GetString());
        Assert.Equal(1, first.GetProperty("passingChecks").GetInt32());
        Assert.Equal(3, first.GetProperty("totalChecks").GetInt32());
    }

    [Fact]
    public void Results_without_checks_still_deserialize()
    {
        var result = JsonSerializer.Deserialize<ValidationResult>("""{"passed":true,"passingTests":2,"totalTests":2,"feedback":"All tests passed.","nextLessonSlug":"next"}""", new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        Assert.True(result.Passed);
        Assert.Null(result.Checks);
    }
}
