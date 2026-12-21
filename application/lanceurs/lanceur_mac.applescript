-- macOS launcher of “CT-CORA3D” (compiled into a .app by creer_app_mac.sh).
-- Starts application/lancer_mac.sh in the background: that script chooses the Python environment
-- and starts the local server, which opens the window of the application itself.
on run
	set appPath to POSIX path of (path to me)
	set dossier to do shell script "dirname " & quoted form of appPath
	set lanceur to dossier & "/application/lancer_mac.sh"
	try
		do shell script "test -f " & quoted form of lanceur
	on error
		display alert "CT-CORA3D" message "The “application” folder was not found: the application must stay in the CT-CORA3D folder." as critical
		return
	end try
	do shell script "nohup /bin/bash " & quoted form of lanceur & " > /dev/null 2>&1 &"
end run
