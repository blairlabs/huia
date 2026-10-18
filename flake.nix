{
  description = "Development shell";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "aarch64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];

      forAllSystems =
        function:
        nixpkgs.lib.genAttrs systems (
          system:
          function (
            import nixpkgs {
              inherit system;
            }
          )
        );

      # Must match "packageManager" in package.json (package-manager-strict).
      # nixpkgs' pnpm lags upstream and its source build can't be overridden to
      # newer 12.x releases, so use pnpm's official prebuilt binary from npm.
      # Hashes are the npm `dist.integrity` of each @pnpm/exe.<platform> tarball:
      #   npm view @pnpm/exe.<platform>@<version> dist.integrity
      pnpmVersion = "12.14.0";
      pnpmPlatforms = {
        aarch64-darwin = {
          platform = "darwin-arm64";
          hash = "sha512-tnrdUB8ecJoehuKKqi1YHCBVl61xtJ9XVGcx5EviC6fWO4DeGI8GtXrjvJxDBM3nuVjJeWistgsUp/N142x4sw==";
        };
        aarch64-linux = {
          platform = "linux-arm64";
          hash = "sha512-7joGShZ44Nk3WpNU+60JoOPjCXlgxhJAq11S2UiVtwCUDgTer1yTPPfxGW8pxaD6046actYLIYDbZNlubHWs0A==";
        };
        x86_64-linux = {
          platform = "linux-x64";
          hash = "sha512-F6K8e/jWxiuEYJaQtRRUG9ynBSTEHa+t7Lf86MKuOO5UA7WVVMbi+oB8nY6iKW++ncWS2yG6T9faXZGxqNsfoQ==";
        };
      };

      mkPnpm =
        pkgs:
        let
          inherit (pnpmPlatforms.${pkgs.stdenv.hostPlatform.system}) platform hash;
        in
        pkgs.stdenvNoCC.mkDerivation {
          pname = "pnpm";
          version = pnpmVersion;

          src = pkgs.fetchurl {
            url = "https://registry.npmjs.org/@pnpm/exe.${platform}/-/exe.${platform}-${pnpmVersion}.tgz";
            inherit hash;
          };

          nativeBuildInputs = [
            pkgs.makeWrapper
          ]
          ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [ pkgs.autoPatchelfHook ];
          buildInputs = pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [ pkgs.stdenv.cc.cc.lib ];

          dontConfigure = true;
          dontBuild = true;
          dontStrip = true;

          installPhase = ''
            runHook preInstall
            install -Dm755 pnpm "$out/bin/pnpm"
            makeWrapper "$out/bin/pnpm" "$out/bin/pnpx" --add-flags dlx
            ln -s pnpm "$out/bin/pn"
            ln -s pnpx "$out/bin/pnx"
            runHook postInstall
          '';

          meta.mainProgram = "pnpm";
        };
    in
    {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_24
            (mkPnpm pkgs)
            git
          ];

          shellHook = ''
            echo "node $(node --version)"
            echo "pnpm $(pnpm --version)"
          '';
        };
      });
    };
}
