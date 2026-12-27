export type ManifestType = 'tools' | 'agents' | 'features' | 'models' | 'memory';

export const MANIFEST_TYPES: readonly ManifestType[] = [
  'tools',
  'agents',
  'features',
  'models',
  'memory',
] as const;

export type SettingFieldType = 'boolean' | 'string' | 'number' | 'select';

export interface SettingFieldSchema {
  type: SettingFieldType;
  label: string;
  defaultValue: boolean | string | number;
  options?: readonly string[];
}

export type SettingsSchema = Readonly<Record<string, SettingFieldSchema>>;

export interface Manifest {
  readonly id: string;
  readonly type: ManifestType;
  readonly name: string;
  readonly icon: string;
  readonly permissions: readonly string[];
  readonly settingsSchema: SettingsSchema;
  readonly enabled: boolean;
  readonly description?: string;
  readonly comingSoon?: boolean;
}

export function filterManifests(
  manifests: readonly Manifest[],
  type: ManifestType,
  query: string,
): Manifest[] {
  const normalized = query.trim().toLowerCase();

  return manifests.filter((manifest) => {
    if (manifest.type !== type) {
      return false;
    }
    if (!normalized) {
      return true;
    }

    const matchesName = manifest.name.toLowerCase().includes(normalized);
    const matchesDescription = manifest.description?.toLowerCase().includes(normalized) ?? false;
    const matchesPermission = manifest.permissions.some((perm) =>
      perm.toLowerCase().includes(normalized),
    );

    return matchesName || matchesDescription || matchesPermission;
  });
}
