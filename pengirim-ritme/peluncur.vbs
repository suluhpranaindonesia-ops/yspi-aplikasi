' Menjalankan pengirim ritme trivia TANPA jendela konsol (pola sama dengan
' kewajiban\jalankan-diam.vbs). Didaftarkan di Penjadwal Tugas Windows tiap 5 menit
' oleh Daniel (bukan oleh agen). Jendela konsol yang tertutup orang bisa mematikan
' putaran di tengah jalan, jadi dipakai wscript tanpa jendela.
Option Explicit
Dim shell, fso, perintah
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
' Folder kerja = folder berkas ini sendiri, jadi peluncur tetap benar di mana pun foldernya.
shell.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)
perintah = "node --no-warnings kirim.mjs --nyata"
WScript.Quit shell.Run(perintah, 0, True)
