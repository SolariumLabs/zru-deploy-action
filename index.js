import axios from "axios";
const core = require("@actions/core");

const base_url = `${core.getInput("api_endpoint", {
	required: false,
})}/builder/instance/api`;
const timeout = core.getInput("timeout", { required: false });
const api_key = core.getInput("api_key", { required: true });
const headers = {
	Authorization: api_key,
	"Content-Type": "application/json",
};

const parameters = {
	solutionId: core.getInput("solution_id", { required: true }),
	parameters: JSON.parse(core.getInput("parameters", { required: true })),
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const deploy = async () => {
	try {
		// Create the instance in the platform  first
		const instanceDeploy = await axios.post(`${base_url}/deploy`, parameters, {
			headers,
		});

		if (instanceDeploy.status !== 200 && instanceDeploy.status !== 201) {
			console.log("Something went wrong...");
			console.log(instanceDeploy.data);
			throw new Error("Instance deploy status not in 2xx");
		} else {
			console.log("Started deployment...");
			const instanceId = instanceDeploy.data.instance.id;
			await sleep(10000);

			let i = 0,
				keepGoing = true;
			while (keepGoing) {
				try {
					let state;
					let deploymentOutput;
					try {
						const deploymentDetails = await axios.get(
							`${base_url}/details?instanceId=${instanceId}`,
							{ headers }
						);
						state = deploymentDetails.data.metadata.status;
						console.log(`Current state: ${state}`);

						if (state && state.toUpperCase() === "DEPLOYED") {
							deploymentOutput = deploymentDetails.data.metadata.output;
						}
					} catch (error) {
						console.error(
							`Error fetching details of deployment: ${error}. Retrying...`
						);
					}

					if (i > timeout * 6) {
						console.error(`Timing out after ${timeout} minutes.`);
						core.setOutput(
							"deployment_output",
							`Timing out after ${timeout} minutes.`
						);
						throw new Error("Instance deployment timed out");
					}

					if (state && state.toUpperCase() === "DEPLOYED") {
						console.log("Deployed successfully!");
						core.setOutput(
							"deployment_output",
							JSON.stringify(deploymentOutput)
						);

						keepGoing = false;
						return;
					} else if (state && state.toUpperCase() === "FAILED") {
						throw new Error("Instance failed to deploy in ZRU");
					}
				} catch (e) {
					throw new Error(`Instance deployment failed: ${e}`);
				}

				await sleep(10000);
				i++;
			}
		}
	} catch (e) {
		// Show what the API said (e.g. "Could not deploy instance: ..."), not just "status code 400".
		const apiMessage = e.response?.data?.message;
		core.setFailed(
			`Deployment failed: ${apiMessage ? `${apiMessage} (HTTP ${e.response.status})` : e}`
		);
	}
};

deploy();
