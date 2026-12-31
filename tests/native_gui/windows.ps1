$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json

try {
    if ($request.operation -eq "recover-trash") {
        $shell = New-Object -ComObject Shell.Application
        $trash = $shell.Namespace(10)
        $parent = Split-Path -Parent $request.path
        $leaf = Split-Path -Leaf $request.path
        $recycledItems = @($trash.Items() | Where-Object {
            $_.Name -ceq $leaf -and
            $_.ExtendedProperty("System.Recycle.DeletedFrom") -eq $parent
        })
        if ($recycledItems.Count -ne 1) { throw "Expected one matching Recycle Bin artifact, found $($recycledItems.Count)" }
        $recycledItems[0].InvokeVerb("undelete")
        @{ok = $true} | ConvertTo-Json -Compress
        exit 0
    }

    $process = Get-Process -Id $request.process
    $process.Refresh()
    if ($process.MainWindowHandle -eq 0) { throw "Waiting for application window" }
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
    $elements = @($root) + @($root.FindAll(
        [System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.Condition]::TrueCondition
    ))
    if ($request.operation -eq "all-text") {
        @{text = ($elements | ForEach-Object { $_.Current.Name }) -join "`n"} |
            ConvertTo-Json -Compress
        exit 0
    }

    $element = $null
    if ($request.identifier) {
        $element = $elements | Where-Object {
            $_.Current.AutomationId -ceq $request.identifier
        } | Select-Object -First 1
    }
    if (-not $element -and $request.name) {
        $element = $elements | Where-Object {
            $_.Current.Name -ceq $request.name
        } | Select-Object -First 1
    }
    if ($request.operation -eq "press") {
        $candidates = @($elements | Where-Object {
            ($request.identifier -and $_.Current.AutomationId -ceq $request.identifier) -or
            ($request.name -and $_.Current.Name -ceq $request.name)
        })
        $element = $candidates | Where-Object {
            $candidatePattern = $null
            $_.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$candidatePattern) -or
            $_.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$candidatePattern)
        } | Select-Object -First 1
        if (-not $element) {
            throw "No actionable match: $(($candidates | ForEach-Object { $_.Current.ControlType.ProgrammaticName }) -join ', ')"
        }
    }
    if (-not $element) { throw "Control unavailable: $($request.identifier) $($request.name)" }

    switch ($request.operation) {
        "press" {
            $pattern = $null
            if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) {
                $pattern.Invoke()
            } elseif ($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) {
                $pattern.Toggle()
            } else {
                throw "Control has no action pattern: $($element.Current.ControlType.ProgrammaticName)"
            }
            @{ok = $true} | ConvertTo-Json -Compress
        }
        "set" {
            $pattern = $element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            $pattern.SetValue($request.value)
            @{ok = $true} | ConvertTo-Json -Compress
        }
        default {
            @{name = $element.Current.Name; role = $element.Current.ControlType.ProgrammaticName} |
                ConvertTo-Json -Compress
        }
    }
} catch {
    @{error = $_.Exception.Message} | ConvertTo-Json -Compress
    exit 1
}
