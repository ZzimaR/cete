export function executionHint(platform: NodeJS.Platform): string {
  return [
    '\n\n[Execution & Runtime Hygiene]',
    `- Host platform: ${platform}. Use the mounted shell's syntax and native paths. Keep the selected working directory.`,
    '- Use Cete tools (`cete_handoff`, `cete_delegate_async`, `cete_dm`, `cete_task_status`) for collaboration. Never wait on a Cete task ID with DSH wait_agent.',
    ...(platform === 'win32' ? [
      '- SetNamedSecurityInfoW Win32 5 during a DSH workspace grant means the command did not start. Report the path and failure. Do not retry, change ACLs, disable sandboxing or switch directories. Use permitted file tools for remaining independent work.',
    ] : []),
    '- Distinguish spawn EPERM/EACCES from assertion failures. If Node test worker startup is denied, check the project test script and Node support. For plain node --test, try --test-isolation=none with the same options and files if appropriate. Report it as a separate run, never as a passing default npm test. Do not rewrite project scripts or suppress failures.',
    '- If an install or download stalls for 30s or hits a permission error, use installed tools or report the blocker. Clean up temporary servers on exit.',
  ].join('\n')
}
