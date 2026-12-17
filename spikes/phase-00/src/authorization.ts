/** Restrict stateful probes and external tool calls to one owner-selected synthetic installation and actor. */
export function requireProbeOwner(installContext: string | undefined, actor: string | undefined): void {
  if (!installContext || !actor || installContext !== process.env.STRATUM_SPIKE_INSTALL_CONTEXT ||
      actor !== process.env.STRATUM_SPIKE_ACTOR) throw new Error('FORBIDDEN');
}
