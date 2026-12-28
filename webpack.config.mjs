import path from "node:path";
import { fileURLToPath } from "node:url";
import MinimizerPlugin from "minimizer-webpack-plugin";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default (_env, argv = {}) => {
  const production = argv.mode === "production";

  return {
    mode: production ? "production" : "development",
    target: ["web", "es2022"],
    entry: {
      background: "./src/background.ts",
      content: "./src/content.ts",
      "page-hook": "./src/page-hook.ts"
    },
    output: {
      path: path.resolve(__dirname, "dist"),
      filename: "[name].js",
      clean: production,
      iife: true,
      pathinfo: false,
      publicPath: ""
    },
    devtool: false,
    resolve: {
      extensions: [".ts", ".js"]
    },
    module: {
      rules: [
        {
          test: /\.ts$/,
          exclude: /node_modules/,
          use: {
            loader: "ts-loader",
            options: {
              transpileOnly: true,
              compilerOptions: {
                noEmit: false,
                sourceMap: false,
                inlineSourceMap: false,
                inlineSources: false,
                declaration: false,
                declarationMap: false,
                removeComments: production
              }
            }
          }
        }
      ]
    },
    optimization: {
      minimize: production,
      minimizer: production
        ? [
            new MinimizerPlugin({
              extractComments: false,
              minify: MinimizerPlugin.terserMinify,
              minimizerOptions: {
                compress: {
                  passes: 2,
                  defaults: true
                },
                mangle: {
                  toplevel: true
                },
                format: {
                  comments: false,
                  beautify: false,
                  ascii_only: true,
                  semicolons: true
                },
                keep_classnames: false,
                keep_fnames: false
              }
            })
          ]
        : [],
      splitChunks: false,
      runtimeChunk: false,
      concatenateModules: true,
      usedExports: true,
      providedExports: true,
      innerGraph: true,
      moduleIds: "deterministic",
      chunkIds: "deterministic"
    },
    performance: {
      hints: false
    }
  };
};
