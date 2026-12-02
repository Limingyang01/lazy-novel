import globals from "globals";

export default [{
    // .vscode-test 是下载的整个 VSCode 发行版，不排除会让 eslint 撑爆 V8 堆
    ignores: [".vscode-test/**", "node_modules/**", "vendor/qingjuan/**"],
}, {
    files: ["**/*.js"],
    languageOptions: {
        globals: {
            ...globals.commonjs,
            ...globals.node,
            ...globals.mocha,
        },

        ecmaVersion: 2022,
        sourceType: "module",
    },

    rules: {
        "no-const-assign": "warn",
        "no-this-before-super": "warn",
        "no-undef": "warn",
        "no-unreachable": "warn",
        "no-unused-vars": "warn",
        "constructor-super": "warn",
        "valid-typeof": "warn",
    },
}];
