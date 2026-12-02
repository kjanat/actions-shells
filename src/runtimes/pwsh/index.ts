import launcher from './launcher.ps1' with { type: 'text' };
import versionCheck from './versionCheck.ps1' with { type: 'text' };

const launch = `${versionCheck};
${launcher}`;

export { launch, versionCheck };
