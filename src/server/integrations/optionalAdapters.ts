export interface OptionalIntegrationAdapter {
  readonly providerId: 'bitsbee_ops' | 'tree';
  readonly displayName: string;
  getStatus(): {
    configured: false;
    status: 'NOT_CONFIGURED';
    reason: string;
    requiredInformation: string[];
  };
  execute(): Promise<never>;
}

/**
 * Bitsbee Ops Adapter (Not Configured)
 * Bitsbee Labs operates custom software/MCP pipelines (e.g. Homingo Ops / Hooks)
 * without a public self-serve REST API specification.
 * Per AURA's strict honesty policy, this adapter does not simulate API responses.
 */
export class BitsbeeOpsAdapter implements OptionalIntegrationAdapter {
  readonly providerId = 'bitsbee_ops' as const;
  readonly displayName = 'Bitsbee Ops';

  getStatus() {
    return {
      configured: false as const,
      status: 'NOT_CONFIGURED' as const,
      reason:
        'Bitsbee Ops operates via private per-deployment APIs / MCP servers without public self-serve documentation.',
      requiredInformation: [
        'Verified deployment base URL or MCP server endpoint',
        'Authentication scheme (Bearer token / OAuth client credentials)',
        'Approved operational workflow endpoint schema',
      ],
    };
  }

  async execute(): Promise<never> {
    throw new Error(
      'Bitsbee Ops is Not Configured. Provide verified deployment endpoints and credentials before invoking Bitsbee Ops.',
    );
  }
}

/**
 * Optional Tree Integration Adapter (Not Configured)
 * Tree's exact external API endpoints and capabilities are unverified in public docs.
 */
export class TreeIntegrationAdapter implements OptionalIntegrationAdapter {
  readonly providerId = 'tree' as const;
  readonly displayName = 'Tree (Optional)';

  getStatus() {
    return {
      configured: false as const,
      status: 'NOT_CONFIGURED' as const,
      reason:
        'Optional Tree adapter slot is unconfigured because official Tree API endpoints and credentials have not been verified.',
      requiredInformation: [
        'Official Tree API documentation URL',
        'Target endpoint base URL & authentication token',
      ],
    };
  }

  async execute(): Promise<never> {
    throw new Error(
      'Tree integration is Not Configured. Core AURA features operate independently without Tree.',
    );
  }
}
