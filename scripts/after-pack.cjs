// Grava ícone e dados de versão no executável. O caminho padrão do Electron Builder baixa um pacote com links
// simbólicos do macOS, que o Windows só extrai com privilégio extra ou modo de desenvolvedor.
const { readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { NtExecutable, NtExecutableResource, Data, Resource } = require('resedit');

module.exports = async ({ appOutDir, packager }) => {
  const { version, productName } = packager.appInfo;
  const name = `${packager.platformSpecificBuildOptions.executableName}.exe`;
  const file = path.join(appOutDir, name);
  const exe = NtExecutable.from(await readFile(file));
  const resources = NtExecutableResource.from(exe);

  const icon = Data.IconFile.from(await readFile(path.join(packager.projectDir, 'build/icon.ico')));
  const [group] = Resource.IconGroupEntry.fromEntries(resources.entries);
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icon.icons.map((i) => i.data));

  const [info] = Resource.VersionInfo.fromEntries(resources.entries);
  const [major, minor, patch] = version.split('.').map(Number);
  info.setFileVersion(major, minor, patch, 0);
  info.setProductVersion(major, minor, patch, 0);
  for (const language of info.getAllLanguagesForStringValues()) {
    info.setStringValues(language, {
      ProductName: productName, FileDescription: productName, CompanyName: productName, LegalCopyright: productName,
      InternalName: name, OriginalFilename: name, FileVersion: version, ProductVersion: version,
    });
  }
  info.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  await writeFile(file, Buffer.from(exe.generate()));
};
