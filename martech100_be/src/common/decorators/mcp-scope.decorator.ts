import { SetMetadata } from '@nestjs/common';

export const MCP_SCOPE = 'mcp-scope';
export const McpScope = (scope: string) => SetMetadata(MCP_SCOPE, scope);
