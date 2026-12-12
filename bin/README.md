# Optional mail binary

`mail.exe` is not shipped in the public release archive because the upstream
`uGmTEAM/mail-cli` repository does not declare a redistribution license.

To enable the `mail_*` tools locally, build it from the upstream source:

```powershell
git clone https://github.com/uGmTEAM/mail-cli
cd mail-cli
$env:CGO_ENABLED = '0'
go build -o ..\mail.exe .
```

Place the resulting `mail.exe` in this `bin` directory. `mail.js` looks for
`bin/mail.exe` relative to the plugin root; without it, `mail_*` tools report a
missing-binary error and the rest of the plugin continues to work.
